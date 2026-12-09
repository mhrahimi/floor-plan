/* Floor Planner: the 3D view.
 *
 * index.html loads this file only when someone opens the 3D view, so the plan editor never
 * depends on it. It receives a plain copy of the drawing (see model3D() in index.html), never
 * changes it, draws only when something moves, and releases its WebGL context when closed.
 * Every event handler is guarded: if anything here fails, options.onError() is called and the
 * host closes the view; the editor keeps working.
 *
 * window.FP3D = { api, create(host, model, options) -> controller, swatch(finish, {w, h}) -> Promise of a JPEG data URL, counters }
 * controller.render(opts) makes a photo-like picture of the current view: the GPU draws what each pixel shows (colour, which
 * way it faces, how far away it is, window glass), and workers trace the light (sun, sky through the windows, room lights,
 * light bouncing between surfaces) for those pixels, pass after pass, then clean up the noise. See render() below.
 * Plan coordinates are centimetres with y pointing down the screen. In 3D, x stays x,
 * height is y, and the plan's y becomes z. Heights come from the drawing: each wall part has its own
 * height (the ceiling of the room it borders), doors carry their head height, windows their sill and head.
 */
(function () {
  'use strict';
  const API = 24;
  const counters = {created: 0, destroyed: 0, contextsCreated: 0, contextsReleased: 0, errors: 0};

  /* ---------- colours ---------- */
  const hex = h => {
    h = String(h || '').replace('#', '');
    if (!/^[0-9a-f]{6}$/i.test(h)) h = 'dcd6cc';
    return [parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255, 1];
  };
  const C = {
    bg: hex('eef0ec'), ground: hex('e1e4dd'), grid: hex('cdd2c8'),
    wall: hex('f4f2ed'), wallTop: hex('2b2f35'), sill: hex('ebe8e1'),
    door: hex('d6bf98'), glass: [0.6, 0.77, 0.9, 0.3],
    fabric: hex('b7c1cc'), cushion: hex('cbd3db'), linen: hex('f3f1ec'), pillow: hex('ffffff'),
    wood: hex('cdb592'), woodDark: hex('a88d69'), appliance: hex('eceeee'), dark: hex('3a3f46'), steel: hex('c3c8cc'),
    counter: hex('e4e0d8'), counterTop: hex('cbc5bb'), porcelain: hex('fbfbf9'), stone: hex('dbd5ca'), box: hex('dcd6cc'), ink: hex('2b2f35'),
    shirt: hex('7d93ab'), pants: hex('4f5b69'), skin: hex('ddd6cd'), shoes: hex('33383f'), hair: hex('5b534c'), chair: hex('3f454d'),
    legs: hex('4a4038'), mattress: hex('f7f6f2'), duvet: hex('e9edf1'), throw: hex('a3b09f'), headboard: hex('c4b8a8'), pad: hex('d6cdbf'),
    handle: hex('9ea5ac'), chrome: hex('d7dbde'), glassDark: hex('30363c'), cab: hex('dcd7ce'), front: hex('e9e5dd'), kick: hex('8f8a82'),
    frame: hex('5d646c'), casing: hex('fbfaf7'), beanbag: hex('c49e55'), seam: hex('a8843f'), woodMid: hex('c0a684'), boxLid: hex('d3cbbe'),
    riser: hex('e2ddd4'), tread: hex('b99b75'), rail: hex('5a5048'), keys: hex('e4e6e8'), screen: hex('23272c'),
    pBody: hex('2f3337'), pTrim: hex('464b51'), pPlate: hex('8a7a54'), pLit: hex('aebfce'), alu: hex('c4c9ce'), m5base: hex('33373c'), printed: hex('e2863c'),
    ceiling: hex('f4f3ef'), renderGround: hex('a19e94'),
    chestRed: hex('b3352c'), cabGrey: hex('8f969c'), cabDoor: hex('9aa1a7'), machine: hex('6b787e'), machineLight: hex('7c898f'), machineDark: hex('454e53'),
    castIron: hex('3e5f78'), mini: hex('35393e'), bottle: hex('9fcbe8'), hot: hex('c9473d'), cold: hex('3f78b5'), ceramic: hex('eeeae2'), vase2: hex('b79a7e'),
    twig: hex('5a4a3a'), decorBall: hex('d8cdb8'),
    lampBlack: hex('26282b'), ladderBlack: hex('232325'), shadeIn: hex('f1ede4'), bulb: hex('fff4dc'), nesBlack: hex('222427'), nesTank: hex('3a4045'), nesGold: hex('b99a5f'),
    peg: hex('ecebe6'), hole: hex('5c6168'), pot: hex('b8714f'), leaf: hex('6f8f5e'), toolRed: hex('c94b3c'), toolYellow: hex('e0b040'),
    planter: hex('e6e2d9'), soil: hex('4a3b2f'), stem: hex('6f6a44'), leaves: [hex('5e8250'), hex('4a6e40'), hex('76985f'), hex('557a49')],
    rackBlack: hex('2b2d30'), rackBoard: hex('7c7e7f'), slot: hex('0e0f10'), butcher: hex('d3a873'), butcherSeam: hex('b48a58'), benchBlack: hex('27292c'),
    outlet: hex('d8dadb'), switchRed: hex('c63a2e'), alexWhite: hex('f3f3f0'), alexIn: hex('b9bab4'), marble: hex('1f2124'), filament: hex('ff9838'),
    bulbGlass: [0.87, 0.9, 0.98, 0.17],
    toolBlack: hex('232528'), binBlack: hex('26282b'), binOrange: hex('f06a1d'), binClear: hex('dfe4e7'), screenWhite: hex('f5f6f3'), screenBlack: hex('1b1c1e'),
    caseWhite: hex('eceeee'), capGrey: hex('d9dcdd'), rustic: hex('7b5434'), deskFrame: hex('202225'),
  };
  /* the OSP Napa's laminates: the top and its edge, and the edge's grooves */
  const NAPA = {espresso: [hex('3f2d24'), hex('2a1e18')], mahogany: [hex('6a3123'), hex('4a2118')], walnut: [hex('7a5a40'), hex('56402c')]};
  const BOOKS = ['8c4a3c', '3f5d7a', 'c9a227', '5b7a52', 'e7e1d2', '6d4f7a', 'b86b3f', '2f3b45'].map(hex);   // book spines
  const floorColor = c => { const v = hex(c); return v[0] > .99 && v[1] > .99 && v[2] > .99 ? hex('f8f7f3') : v; };

  /* ---------- 2D helpers (plan coordinates) ---------- */
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  function cleanPoly(pts) {
    const out = [];
    for (const p of pts || []) {
      if (!p || !isFinite(p.x) || !isFinite(p.y)) return [];
      const q = out[out.length - 1];
      if (!q || Math.abs(q.x - p.x) > .01 || Math.abs(q.y - p.y) > .01) out.push({x: +p.x, y: +p.y});
    }
    while (out.length > 1 && Math.abs(out[0].x - out[out.length - 1].x) <= .01 && Math.abs(out[0].y - out[out.length - 1].y) <= .01) out.pop();
    return out;
  }
  function area2(pts) { let a = 0; for (let i = 0, n = pts.length; i < n; i++) { const p = pts[i], q = pts[(i + 1) % n]; a += p.x * q.y - q.x * p.y; } return a / 2; }
  function inTri(p, a, b, c) {
    const d1 = (p.x - b.x) * (a.y - b.y) - (a.x - b.x) * (p.y - b.y);
    const d2 = (p.x - c.x) * (b.y - c.y) - (b.x - c.x) * (p.y - c.y);
    const d3 = (p.x - a.x) * (c.y - a.y) - (c.x - a.x) * (p.y - a.y);
    return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
  }
  /* ear clipping; falls back to a fan for shapes it can't untangle, so it always terminates */
  function triangulate(pts) {
    const n = pts.length; if (n < 3) return [];
    if (n === 3) return [[0, 1, 2]];
    const sg = area2(pts) > 0 ? 1 : -1, idx = Array.from({length: n}, (_, i) => i), out = [];
    let guard = 0;
    while (idx.length > 3 && guard++ < 10000) {
      let cut = false;
      for (let i = 0; i < idx.length; i++) {
        const i0 = idx[(i + idx.length - 1) % idx.length], i1 = idx[i], i2 = idx[(i + 1) % idx.length];
        const a = pts[i0], b = pts[i1], c = pts[i2];
        if (((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) * sg <= 1e-9) continue;
        let blocked = false;
        for (const j of idx) { if (j !== i0 && j !== i1 && j !== i2 && inTri(pts[j], a, b, c)) { blocked = true; break; } }
        if (blocked) continue;
        out.push([i0, i1, i2]); idx.splice(i, 1); cut = true; break;
      }
      if (!cut) { for (let i = 1; i < idx.length - 1; i++) out.push([idx[0], idx[i], idx[i + 1]]); return out; }
    }
    if (idx.length === 3) out.push([idx[0], idx[1], idx[2]]);
    return out;
  }
  /* outlines carry ins(d): the same outline moved inward by d, point for point (rounded slabs and basins use it) */
  function rect(x0, y0, x1, y1) {
    const r = [{x: x0, y: y0}, {x: x1, y: y0}, {x: x1, y: y1}, {x: x0, y: y1}], sx = x1 >= x0 ? 1 : -1, sy = y1 >= y0 ? 1 : -1;
    r.ins = d => { d = Math.max(0, Math.min(d, Math.abs(x1 - x0) / 2 - .01, Math.abs(y1 - y0) / 2 - .01)); return rect(x0 + d * sx, y0 + d * sy, x1 - d * sx, y1 - d * sy); };
    return r;
  }
  function ellipse(cx, cy, rx, ry, seg) {
    const r = Array.from({length: seg}, (_, i) => { const a = i / seg * Math.PI * 2; return {x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry}; });
    r.ins = d => ellipse(cx, cy, Math.max(rx - d, .02), Math.max(ry - d, .02), seg);
    return r;
  }

  /* ---------- mesh building: interleaved x y z, nx ny nz, r g b a ---------- */
  class Mesh {
    constructor() { this.v = []; }
    vert(p, n, c) { this.v.push(p[0], p[1], p[2], n[0], n[1], n[2], c[0], c[1], c[2], c.length > 3 ? c[3] : 1); }
    tri(a, b, c, n, col) { this.vert(a, n, col); this.vert(b, n, col); this.vert(c, n, col); }
    quad(a, b, c, d, n, col) { this.tri(a, b, c, n, col); this.tri(a, c, d, n, col); }
    get count() { return this.v.length / 10; }
  }
  /* extrude a plan polygon from height z0 to z1; normals point outward whichever way it winds.
   * With smooth set, sides meeting at less than about 36 degrees share their normals, so curves look round. */
  function prism(mesh, pts, z0, z1, col, topCol, smooth, pat, style) {   // style(nx, nz): [colour, pattern] for a side facing that way, or null
    pts = cleanPoly(pts);
    if (pts.length < 3 || !isFinite(z0) || !isFinite(z1) || !(z1 > z0)) return false;
    const A = area2(pts); if (!(Math.abs(A) > 1e-4)) return false;
    const s = A > 0 ? 1 : -1, n = pts.length, E = [];
    for (let i = 0; i < n; i++) {
      const a = pts[i], b = pts[(i + 1) % n], dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy);
      E.push(L < 1e-6 ? null : [s * dy / L, 0, -s * dx / L, L]);
    }
    const vn = (f, g) => (!smooth || !g || f[0] * g[0] + f[2] * g[2] < .81) ? f : (unit3([f[0] * f[3] + g[0] * g[3], 0, f[2] * f[3] + g[2] * g[3]]) || f);
    for (let i = 0; i < n; i++) {
      const f = E[i]; if (!f) continue;
      const st = style ? style(f[0], f[2]) : null, ec = st ? st[0] : col, ep = st ? st[1] : pat;
      const pk = 1 + (ep > 0 ? Math.round(ep) : 0), sc = v => pk === 1 ? v : [v[0] * pk, v[1] * pk, v[2] * pk];
      const a = pts[i], b = pts[(i + 1) % n], na = sc(vn(f, E[(i - 1 + n) % n])), nb = sc(vn(f, E[(i + 1) % n]));
      mesh.vert([a.x, z0, a.y], na, ec); mesh.vert([b.x, z0, b.y], nb, ec); mesh.vert([b.x, z1, b.y], nb, ec);
      mesh.vert([a.x, z0, a.y], na, ec); mesh.vert([b.x, z1, b.y], nb, ec); mesh.vert([a.x, z1, a.y], na, ec);
    }
    for (const [i, j, k] of triangulate(pts)) {
      mesh.tri([pts[i].x, z1, pts[i].y], [pts[j].x, z1, pts[j].y], [pts[k].x, z1, pts[k].y], [0, 1, 0], topCol || col);
      if (z0 > .5) mesh.tri([pts[i].x, z0, pts[i].y], [pts[k].x, z0, pts[k].y], [pts[j].x, z0, pts[j].y], [0, -1, 0], col);
    }
    return true;
  }
  function flat(mesh, pts, z, col) {
    pts = cleanPoly(pts); if (pts.length < 3 || !(Math.abs(area2(pts)) > 1e-4)) return false;
    for (const [i, j, k] of triangulate(pts)) mesh.tri([pts[i].x, z, pts[i].y], [pts[j].x, z, pts[j].y], [pts[k].x, z, pts[k].y], [0, 1, 0], col);
    return true;
  }

  /* ---------- 3D helpers ---------- */
  const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  function unit3(a) { const l = Math.hypot(a[0], a[1], a[2]); return l > 1e-12 ? [a[0] / l, a[1] / l, a[2] / l] : null; }
  function newell(r) {   // area vector of a loop of points (twice the area, by the right-hand rule)
    let x = 0, y = 0, z = 0;
    for (let i = 0, n = r.length; i < n; i++) { const a = r[i], b = r[(i + 1) % n]; x += (a[1] - b[1]) * (a[2] + b[2]); y += (a[2] - b[2]) * (a[0] + b[0]); z += (a[0] - b[0]) * (a[1] + b[1]); }
    return [x, y, z];
  }
  function centroid3(r) { let x = 0, y = 0, z = 0; for (const p of r) { x += p[0]; y += p[1]; z += p[2]; } return [x / r.length, y / r.length, z / r.length]; }
  function bbox(pts) { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const p of pts) { if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x; if (p.y < y0) y0 = p.y; if (p.y > y1) y1 = p.y; } return {x0, y0, x1, y1}; }
  /* a rectangle with rounded corners (seg points per corner), wound like rect() */
  function rrect(x0, y0, x1, y1, r, seg, keep) {   // keep: the same number of points even when the corners are sharp
    if (x1 < x0) [x0, x1] = [x1, x0]; if (y1 < y0) [y0, y1] = [y1, y0];
    r = Math.max(0, Math.min(r || 0, (x1 - x0) / 2 - .01, (y1 - y0) / 2 - .01));
    if (r < .05 && !keep) return rect(x0, y0, x1, y1);
    seg = Math.max(1, seg || 4); const out = [];
    for (const [cx, cy, a0] of [[x1 - r, y0 + r, -90], [x1 - r, y1 - r, 0], [x0 + r, y1 - r, 90], [x0 + r, y0 + r, 180]])
      for (let i = 0; i <= seg; i++) { const a = (a0 + 90 * i / seg) * Math.PI / 180; out.push({x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r}); }
    out.ins = d => { d = Math.max(0, Math.min(d, (x1 - x0) / 2 - .02, (y1 - y0) / 2 - .02)); return rrect(x0 + d, y0 + d, x1 - d, y1 - d, Math.max(0, r - d), seg, true); };
    return out;
  }
  /* move each edge of a (nearly) convex outline inward by d (outward if d < 0) */
  function inset(pts, d) {
    const n = pts.length, s = area2(pts) > 0 ? 1 : -1, out = [];
    const inN = (a, b) => { const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy); return L > 1e-9 ? {x: -s * dy / L, y: s * dx / L} : null; };
    for (let i = 0; i < n; i++) {
      const c = pts[i], n1 = inN(pts[(i - 1 + n) % n], c) || inN(c, pts[(i + 1) % n]), n2 = inN(c, pts[(i + 1) % n]) || n1;
      if (!n1) { out.push({x: c.x, y: c.y}); continue; }
      let mx = n1.x + n2.x, my = n1.y + n2.y; const ml = Math.hypot(mx, my);
      if (ml < 1e-6) { mx = n1.x; my = n1.y; } else { mx /= ml; my /= ml; }
      const k = d / Math.max(.35, mx * n1.x + my * n1.y);
      out.push({x: c.x + mx * k, y: c.y + my * k});
    }
    return out;
  }
  /* two unit vectors across direction t; u follows `side` (default: up, or x for things standing upright) */
  function axisFrame(t, side) {
    const s = side || (Math.abs(t[2]) < .9 ? [0, 0, 1] : [1, 0, 0]), k = dot3(s, t);
    let u = unit3([s[0] - t[0] * k, s[1] - t[1] * k, s[2] - t[2] * k]);
    if (!u) u = unit3(cross3(t, Math.abs(t[0]) < .9 ? [1, 0, 0] : [0, 1, 0])) || [1, 0, 0];
    return [u, cross3(t, u)];
  }
  function circle3(o, u, v, ru, rv, n) {
    const out = [];
    for (let i = 0; i < n; i++) { const g = i / n * Math.PI * 2, a = Math.cos(g) * ru, b = Math.sin(g) * rv; out.push([o[0] + u[0] * a + v[0] * b, o[1] + u[1] * a + v[1] * b, o[2] + u[2] * a + v[2] * b]); }
    return out;
  }
  /* a limb: an elliptical tube from a to b with rounded ends; ra, rb are [radius along side, radius across] */
  function capsuleRings(a, b, ra, rb, n, m, side) {
    const d = sub3(b, a), L = Math.hypot(d[0], d[1], d[2]); if (!(L > 1e-6)) return null;
    const t = [d[0] / L, d[1] / L, d[2] / L], [u, v] = axisFrame(t, side), rings = [];
    const at = (o, s) => [o[0] + t[0] * s, o[1] + t[1] * s, o[2] + t[2] * s];
    const ca = Math.min(ra[0], ra[1]), cb = Math.min(rb[0], rb[1]);
    for (let j = 0; j <= m; j++) { const th = j / m * Math.PI / 2, k = Math.max(.03, Math.sin(th)); rings.push(circle3(at(a, -ca * Math.cos(th)), u, v, ra[0] * k, ra[1] * k, n)); }
    for (let j = m; j >= 0; j--) { const th = j / m * Math.PI / 2, k = Math.max(.03, Math.sin(th)); rings.push(circle3(at(b, cb * Math.cos(th)), u, v, rb[0] * k, rb[1] * k, n)); }
    return rings;
  }
  /* rings for a slab: an outline from z0 to z1 with its top edge rounded (radius r), optionally the
   * bottom edge too (rb), a soft crown on top (dome, like a cushion) and a lean (the top shifted along y) */
  function slabRings(pts, z0, z1, r, rb, steps, dome, lean) {
    if (!pts || pts.length < 3 || !(z1 > z0) || !pts.every(p => isFinite(p.x) && isFinite(p.y)) || !(Math.abs(area2(pts)) > 1e-4)) return null;
    const b = bbox(pts), half = Math.min(b.x1 - b.x0, b.y1 - b.y0) / 2, H = z1 - z0, L = [], shape = d => d > .005 ? (pts.ins ? pts.ins(d) : inset(pts, d)) : pts;
    rb = clamp(rb || 0, 0, Math.min(H * .45, half * .85)); r = clamp(r || 0, 0, Math.min(H - rb, half * .85));
    const push = (d, z) => { const q = L[L.length - 1]; if (!q || Math.abs(q[0] - d) > .01 || Math.abs(q[1] - z) > .01) L.push([d, z]); };
    if (rb > .05) for (let i = 0; i <= steps; i++) { const a = i / steps * Math.PI / 2; push(rb * (1 - Math.sin(a)), z0 + rb * (1 - Math.cos(a))); } else push(0, z0);
    if (r > .05) for (let i = 0; i <= steps; i++) { const a = i / steps * Math.PI / 2; push(r * (1 - Math.cos(a)), z1 - r + r * Math.sin(a)); } else push(0, z1);
    const out = L.map(([d, z]) => { const off = lean ? lean * (z - z0) / H : 0; return shape(d).map(q => [q.x, q.y + off, z]); });
    if (dome > 0) {   // a soft crown: the top outline drawn in toward its middle, a little higher each time
      const t = out[out.length - 1], c = centroid3(t);
      for (const [k, dz] of [[.7, .65], [.36, 1]]) out.push(t.map(p => [c[0] + (p[0] - c[0]) * k, c[1] + (p[1] - c[1]) * k, z1 + dome * dz]));
    }
    return out;
  }

  /* side faces between rings of points (closed loops, all the same length), capped at both ends.
   * Normals come from the geometry and are shared across edges flatter than `crease` degrees. */
  function loft(mesh, rings, col, opt) {
    opt = opt || {};
    const R = rings.length, n = R ? rings[0].length : 0;
    if (R < 2 || n < 3) return false;
    for (const r of rings) { if (r.length !== n) return false; for (const p of r) if (!(isFinite(p[0]) && isFinite(p[1]) && isFinite(p[2]))) return false; }
    let N = null, best = 0;
    for (const r of rings) { const q = newell(r), l = dot3(q, q); if (l > best) { best = l; N = q; } }
    if (!(best > 1e-10)) return false;
    let A = sub3(centroid3(rings[R - 1]), centroid3(rings[0]));
    if (!(dot3(A, A) > 1e-10)) A = N;
    const s = (dot3(N, A) >= 0 ? 1 : -1) * (opt.inside ? -1 : 1);
    const cosC = Math.cos((opt.crease === undefined ? 35 : opt.crease) * Math.PI / 180), F = [];
    for (let k = 0; k < R - 1; k++) {
      const row = [];
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n, q = newell([rings[k][i], rings[k][j], rings[k + 1][j], rings[k + 1][i]]), l = Math.hypot(q[0], q[1], q[2]);
        row.push(l > 1e-9 ? [q[0] * s / l, q[1] * s / l, q[2] * s / l, l] : null);
      }
      F.push(row);
    }
    const corner = (k, i, f) => {   // the normal at ring k, point i, as the face f sees it
      let x = 0, y = 0, z = 0;
      for (let kk = k - 1; kk <= k; kk++) {
        if (kk < 0 || kk > R - 2) continue;
        for (const ii of [(i - 1 + n) % n, i]) {
          const g = F[kk][ii];
          if (g && (g === f || g[0] * f[0] + g[1] * f[1] + g[2] * f[2] >= cosC)) { x += g[0] * g[3]; y += g[1] * g[3]; z += g[2] * g[3]; }
        }
      }
      return unit3([x, y, z]) || f;
    };
    for (let k = 0; k < R - 1; k++) {
      const cc = (opt.bands && opt.bands[k]) || col;
      for (let i = 0; i < n; i++) {
        const f = F[k][i]; if (!f) continue;
        const j = (i + 1) % n, a = rings[k][i], b = rings[k][j], c = rings[k + 1][j], d = rings[k + 1][i];
        const na = corner(k, i, f), nb = corner(k, j, f), nc = corner(k + 1, j, f), nd = corner(k + 1, i, f);
        mesh.vert(a, na, cc); mesh.vert(b, nb, cc); mesh.vert(c, nc, cc);
        mesh.vert(a, na, cc); mesh.vert(c, nc, cc); mesh.vert(d, nd, cc);
      }
    }
    const cap = (ring, dir, cc) => {
      const q = newell(ring), u = unit3(q); if (!u || Math.hypot(q[0], q[1], q[2]) < 1e-6) return;
      const g = s * dir, nrm = [u[0] * g, u[1] * g, u[2] * g], ax = Math.abs(q[0]), ay = Math.abs(q[1]), az = Math.abs(q[2]);
      const p2 = ring.map(ay >= ax && ay >= az ? p => ({x: p[0], y: p[2]}) : ax >= az ? p => ({x: p[1], y: p[2]}) : p => ({x: p[0], y: p[1]}));
      for (const [i, j, k] of triangulate(p2)) mesh.tri(ring[i], ring[j], ring[k], nrm, cc);
    };
    if (opt.top !== false) cap(rings[R - 1], 1, opt.topCol || col);
    const low = Math.min(...rings[0].map(p => p[1]));
    if (opt.bottom === true || (opt.bottom === undefined && !opt.inside && low > .5)) cap(rings[0], -1, col);
    return true;
  }
  /* a closed surface from a grid of points: rows run from one pole to the other, each row a loop */
  function surface(mesh, grid, col, center) {
    const R = grid.length, n = R ? grid[0].length : 0;
    if (R < 3 || n < 3) return false;
    for (const r of grid) for (const p of r) if (!(isFinite(p[0]) && isFinite(p[1]) && isFinite(p[2]))) return false;
    const N = grid.map(r => r.map(() => [0, 0, 0]));
    for (let k = 0; k < R - 1; k++) for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, q = newell([grid[k][i], grid[k][j], grid[k + 1][j], grid[k + 1][i]]);
      for (const [kk, ii] of [[k, i], [k, j], [k + 1, j], [k + 1, i]]) { const m = N[kk][ii]; m[0] += q[0]; m[1] += q[1]; m[2] += q[2]; }
    }
    for (const k of [0, R - 1]) {   // a pole: every point of the row is the same point, so they share one normal
      const r = grid[k]; if (Math.hypot(...sub3(r[0], r[Math.floor(n / 2)])) > 1e-4) continue;
      const m = [0, 0, 0]; for (const q of N[k]) { m[0] += q[0]; m[1] += q[1]; m[2] += q[2]; } N[k] = N[k].map(() => m);
    }
    let score = 0;
    for (let k = 0; k < R; k++) for (let i = 0; i < n; i++) score += dot3(N[k][i], sub3(grid[k][i], center));
    const g = score < 0 ? -1 : 1, nn = (k, i) => { const u = unit3(N[k][i]) || [0, 1, 0]; return [u[0] * g, u[1] * g, u[2] * g]; };
    const area = (a, b, c) => { const q = cross3(sub3(b, a), sub3(c, a)); return dot3(q, q) > 1e-10; };
    for (let k = 0; k < R - 1; k++) for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, a = grid[k][i], b = grid[k][j], c = grid[k + 1][j], d = grid[k + 1][i];
      if (area(a, b, c)) { mesh.vert(a, nn(k, i), col); mesh.vert(b, nn(k, j), col); mesh.vert(c, nn(k + 1, j), col); }
      if (area(a, c, d)) { mesh.vert(a, nn(k, i), col); mesh.vert(c, nn(k + 1, j), col); mesh.vert(d, nn(k + 1, i), col); }
    }
    return true;
  }
  /* the flat top of a slab with a hole in it; both outlines are star-shaped around the hole's centre */
  function rayHit(poly, cx, cy, dx, dy) {
    let best = Infinity;
    for (let i = 0, n = poly.length; i < n; i++) {
      const a = poly[i], b = poly[(i + 1) % n], ex = b.x - a.x, ey = b.y - a.y, den = dx * ey - dy * ex;
      if (Math.abs(den) < 1e-12) continue;
      const t = ((a.x - cx) * ey - (a.y - cy) * ex) / den, s = ((a.x - cx) * dy - (a.y - cy) * dx) / den;
      if (t > 1e-9 && s >= -1e-7 && s <= 1 + 1e-7 && t < best) best = t;
    }
    return best;
  }
  function holedTop(mesh, outer, hole, z, col, W2) {
    let cx = 0, cy = 0; for (const p of hole) { cx += p.x / hole.length; cy += p.y / hole.length; }
    const ang = p => Math.atan2(p.y - cy, p.x - cx), all = [...hole.map(ang), ...outer.map(ang)].sort((a, b) => a - b), A = [];
    for (const a of all) if (!A.length || a - A[A.length - 1] > 1e-7) A.push(a);
    const rows = A.map(a => {
      const dx = Math.cos(a), dy = Math.sin(a), ti = rayHit(hole, cx, cy, dx, dy), to = rayHit(outer, cx, cy, dx, dy);
      return isFinite(ti) && isFinite(to) && to > ti ? [W2({x: cx + dx * ti, y: cy + dy * ti}), W2({x: cx + dx * to, y: cy + dy * to})] : null;
    });
    let ok = 0;
    for (let i = 0; i < rows.length; i++) {
      const r0 = rows[i], r1 = rows[(i + 1) % rows.length]; if (!r0 || !r1) continue;
      mesh.quad([r0[0].x, z, r0[0].y], [r0[1].x, z, r0[1].y], [r1[1].x, z, r1[1].y], [r1[0].x, z, r1[0].y], [0, 1, 0], col); ok++;
    }
    return ok > 2;
  }
  /* a soft shadow on the floor: darkest along the outline (world plan coordinates), fading out over `spread` */
  function softShadow(shade, pts, spread, alpha, z, fill, q) {   // q < 1: fewer points round corners, one band instead of two
    pts = cleanPoly(pts); const n = pts.length; if (n < 3) return;
    const A = area2(pts); if (!(Math.abs(A) > .3) || !(spread > 0)) return;
    const s = A > 0 ? 1 : -1, en = [];
    for (let i = 0; i < n; i++) { const a = pts[i], b = pts[(i + 1) % n], dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy) || 1; en.push({x: s * dy / L, y: -s * dx / L}); }
    const base = [], dir = [];
    for (let i = 0; i < n; i++) {
      const e0 = en[(i - 1 + n) % n], e1 = en[i], p = pts[i], turn = Math.atan2(e0.x * e1.y - e0.y * e1.x, e0.x * e1.x + e0.y * e1.y);
      if (turn * s > 1e-3) {   // an outside corner: round it
        const k = Math.max(1, Math.ceil(Math.abs(turn) / (Math.PI / ((q || 1) >= .9 ? 5 : (q || 1) >= .6 ? 3 : 2)))), a0 = Math.atan2(e0.y, e0.x);
        for (let j = 0; j <= k; j++) { const a = a0 + turn * j / k; base.push(p); dir.push({x: Math.cos(a), y: Math.sin(a)}); }
      } else {
        let mx = e0.x + e1.x, my = e0.y + e1.y; const ml = Math.hypot(mx, my) || 1; mx /= ml; my /= ml;
        const k = 1 / Math.max(.45, mx * e0.x + my * e0.y); base.push(p); dir.push({x: mx * k, y: my * k});
      }
    }
    const m = base.length, one = (q || 1) < .6, F = one ? [0, 1] : [0, .42, 1], AL = one ? [alpha, 0] : [alpha, alpha * .36, 0], N = [0, 1, 0], col = a => [0, 0, 0, a];
    const R = F.map(f => base.map((p, i) => [p.x + dir[i].x * spread * f, z, p.y + dir[i].y * spread * f]));
    for (let j = 0; j < F.length - 1; j++) for (let i = 0; i < m; i++) {
      const i2 = (i + 1) % m, a = R[j][i], b = R[j][i2], c = R[j + 1][i2], d = R[j + 1][i];
      shade.vert(a, N, col(AL[j])); shade.vert(b, N, col(AL[j])); shade.vert(c, N, col(AL[j + 1]));
      shade.vert(a, N, col(AL[j])); shade.vert(c, N, col(AL[j + 1])); shade.vert(d, N, col(AL[j + 1]));
    }
    if (fill) for (const [i, j, k] of triangulate(pts)) shade.tri([pts[i].x, z, pts[i].y], [pts[j].x, z, pts[j].y], [pts[k].x, z, pts[k].y], N, col(alpha));
  }

  /* ---------- materials: a part made in a wood, fabric, metal or stone colour gets that material; wood grain and brushed
   * streaks run along the part's longest side (up a leg, along a tabletop) ---------- */
  const ckey = (r, g, b) => (Math.round(r * 255) << 16) | (Math.round(g * 255) << 8) | Math.round(b * 255);
  const MAT = new Map();
  [[['wood', 'woodDark', 'woodMid', 'tread', 'legs', 'rail', 'door', 'butcher', 'rustic'], 'wood'], [['fabric', 'cushion', 'chair', 'pad', 'duvet', 'throw', 'headboard', 'beanbag', 'mattress', 'linen'], 'fabric'],
   [['steel', 'alu', 'handle', 'machine', 'machineLight', 'cabGrey', 'cabDoor'], 'metal'], [['counterTop', 'stone', 'marble'], 'stone']].forEach(([names, m]) => names.forEach(k => { const c = C[k]; if (c) MAT.set(ckey(c[0], c[1], c[2]), m); }));
  for (const [c] of Object.values(NAPA)) MAT.set(ckey(c[0], c[1], c[2]), 'wood');   // laminate printed with a wood grain
  /* a table can have a finish of its own: a colour, with the wood grain or painted. Its colours are kept off every colour the
     models use, and their material is set for that one object (MATX), so the same colour elsewhere keeps its own */
  const ALLC = new Set([...Object.values(C), ...Object.values(NAPA).flat()].filter(c => Array.isArray(c) && c.length >= 3).map(c => ckey(c[0], c[1], c[2])));
  let MATX = null;
  const matOf = k => MATX && MATX.has(k) ? MATX.get(k) : MAT.get(k);
  function offKey(c) {   // the colour, a shade off any the models use
    const v = [c[0], c[1], c[2], c[3] ?? 1];
    for (let i = 0; i < 12 && ALLC.has(ckey(v[0], v[1], v[2])); i++) { const ch = i % 3; v[ch] = Math.min(1, Math.max(0, v[ch] + (v[ch] > .5 ? -1 : 1) / 255)); }
    return v;
  }
  function woods(it, top, leg) {   // [top, legs]: a table's wood colours, or the finish chosen for it
    const own = typeof it.top === 'string' && /^#[0-9a-f]{6}$/i.test(it.top), grain = it.grain !== false;
    if (!own && grain) return [top, leg];
    if (!own) return [offKey(top), offKey(leg)];   // its own colours, painted: no grain
    const c = hex(it.top), t = offKey(c), l = grain ? offKey([c[0] * .8, c[1] * .8, c[2] * .8, 1]) : t;
    if (grain) { MATX = MATX || new Map(); MATX.set(ckey(t[0], t[1], t[2]), 'wood'); MATX.set(ckey(l[0], l[1], l[2]), 'wood'); }
    return [t, l];
  }
  function tagId(mesh, i0, id) {   // give the vertices added since i0 one material (the floors)
    const v = mesh.v;
    for (let i = i0, n = v.length / 10; i < n; i++) { const o = i * 10, l = Math.hypot(v[o + 3], v[o + 4], v[o + 5]); if (l > .5 && l < 1.5) { const k = (id + 1) / l; v[o + 3] *= k; v[o + 4] *= k; v[o + 5] *= k; } }
  }
  function tagMaterials(mesh, i0) {   // the vertices added to mesh since vertex i0
    const v = mesh.v, n1 = v.length / 10; if (n1 <= i0) return;
    let has = false;
    for (let i = i0; i < n1; i++) { const o = i * 10; if (matOf(ckey(v[o + 6], v[o + 7], v[o + 8]))) { has = true; break; } }
    if (!has) return;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = i0; i < n1; i++) { const o = i * 10; x0 = Math.min(x0, v[o]); x1 = Math.max(x1, v[o]); y0 = Math.min(y0, v[o + 1]); y1 = Math.max(y1, v[o + 1]); z0 = Math.min(z0, v[o + 2]); z1 = Math.max(z1, v[o + 2]); }
    const ex = x1 - x0, ey = y1 - y0, ez = z1 - z0, ax = ey > Math.max(ex, ez) * 1.3 ? 1 : ex >= ez ? 0 : 2;
    for (let i = i0; i < n1; i++) {
      const o = i * 10, m = matOf(ckey(v[o + 6], v[o + 7], v[o + 8])); if (!m) continue;
      const l = Math.hypot(v[o + 3], v[o + 4], v[o + 5]); if (!(l > .5 && l < 1.5)) continue;   // a wall pattern already rides here
      const id = m === 'wood' ? 20 + ax : m === 'fabric' ? 23 : m === 'metal' ? 24 + ax : 27, k = (id + 1) / l;
      v[o + 3] *= k; v[o + 4] *= k; v[o + 5] *= k;
    }
  }

  /* ---------- the kit an object is built with ----------
   * Objects are modelled in their own coordinates (x across, y from the back (-) to the front (+), z up)
   * and placed by the item's position, turn and mirroring. Everything below takes those coordinates:
   *   P(pts, z0, z1, col, top)                 an upright prism; curved sides shade smoothly
   *   P.slab(pts, z0, z1, col, r, {rb, dome, lean, steps})   rounded top (and bottom) edges, crown, lean
   *   P.loft(rings, col, opt)  P.lathe(profile, col, opt)  P.tube(a, b, r, col)  P.limb(a, b, ra, rb, col)
   *   P.path(points, r, col)  P.surf(fn, nu, nv, col, centre, foot)  P.blob(c, r, col, opt)
   *   P.basin(outer, z0, z1, hole, profile, col, inCol)  P.glass(pts, z0, z1)  P.disc(x, y, r, z, col)
   *   P.child(dx, dy, deg) and P.map(fn): the same kit in moved, turned or scaled coordinates
   * Parts that touch the object's floor leave a soft contact shadow; P.only(pts) puts one outline in their
   * place, and P.pad(pts, a) / P.noPad() set the faint shadow under the whole object. */
  function makeKit(ctx, T, Z) {
    const toItem = T || (p => p), toZ = Z || (z => z);
    const W2 = p => ctx.xf(toItem(p));
    const W3 = p => { const q = ctx.xf(toItem({x: p[0], y: p[1]})); return [q.x, toZ(p[2]), q.y]; };
    const touch = (pts, z) => { if (!ctx.locked && toZ(z) < ctx.base + 1.5 && pts && pts.length > 2) ctx.foot.push(pts.map(toItem)); };
    /* a part that can't be built counts as skipped only if its numbers are bad; parts that vanish because
     * the object was drawn tiny (no width left, say) are simply left out */
    const fin2 = pts => !!pts && pts.every(p => isFinite(p.x) && isFinite(p.y)), fin3 = rings => rings.every(r => r.every(p => isFinite(p[0]) && isFinite(p[1]) && isFinite(p[2])));
    const miss = ok => { if (!ok) ctx.skipped++; };
    const P = (pts, z0, z1, col, top) => { const s0 = ctx.solid.count; if (!prism(ctx.solid, pts.map(W2), toZ(z0), toZ(z1), col, top, true)) { miss(fin2(pts) && isFinite(z0) && isFinite(z1)); return; } tagMaterials(ctx.solid, s0); touch(pts, z0); };
    P.q = ctx.q; P.fine = ctx.q >= .6; P.steps = ctx.q >= .9 ? 3 : ctx.q >= .6 ? 2 : 1; P.cs = ctx.q >= .9 ? 3 : ctx.q >= .6 ? 2 : 1;   // corner segments
    P.seg = n => Math.max(4, Math.round(n * ctx.q));
    P.loft = (rings, col, opt) => {
      opt = opt || {}; const s0 = ctx.solid.count;
      if (!loft(opt.glass ? ctx.glass : ctx.solid, rings.map(r => r.map(W3)), col, opt)) { miss(fin3(rings)); return; }
      if (!opt.glass) tagMaterials(ctx.solid, s0);
      if (opt.foot === false) return;
      let zm = Infinity, ri = 0; rings.forEach((r, i) => { for (const p of r) if (p[2] < zm) { zm = p[2]; ri = i; } });
      touch(opt.foot || rings[ri].map(p => ({x: p[0], y: p[1]})), zm);   // touch maps the height
    };
    P.slab = (pts, z0, z1, col, r, opt) => {
      opt = opt || {};
      const rings = slabRings(pts, z0, z1, r, opt.rb, opt.steps || P.steps, opt.dome, opt.lean);
      if (!rings) { miss(fin2(pts) && isFinite(z0) && isFinite(z1)); return; }
      P.loft(rings, col, {topCol: opt.topCol, crease: opt.crease, foot: z0 < ctx.base + 1.5 ? pts : false});
    };
    P.lathe = (prof, col, opt) => {   // circles (or ellipses, with ry) of radius r at height z, from the bottom up
      opt = opt || {}; const n = P.seg(opt.seg || 16), cx = opt.cx || 0, cy = opt.cy || 0, ry = opt.ry || 1;
      P.loft(prof.map(([r, z]) => ellipse(cx, cy, Math.max(r, .02), Math.max(r * ry, .02), n).map(p => [p.x, p.y, z])), col, opt);
    };
    P.tube = (a, b, r, col, opt) => {   // a cylinder, or a cone if r is [ra, rb]
      opt = opt || {}; const d = sub3(b, a), L = Math.hypot(d[0], d[1], d[2]); if (!(L > 1e-6)) return;
      const t = [d[0] / L, d[1] / L, d[2] / L], [u, v] = axisFrame(t, opt.side), n = P.seg(opt.seg || 10);
      const ra = Array.isArray(r) ? r[0] : r, rb = Array.isArray(r) ? r[1] : r;
      P.loft([circle3(a, u, v, ra, ra, n), circle3(b, u, v, rb, rb, n)], col, {foot: opt.foot});
    };
    P.limb = (a, b, ra, rb, col, side) => { const rings = capsuleRings(a, b, ra, rb, P.seg(10), Math.max(2, P.steps), side); if (rings) P.loft(rings, col, {top: false, bottom: false}); else miss(fin3([[a, b]])); };
    P.path = (pts, r, col, opt) => {   // a bent tube through points (taps, rails)
      opt = opt || {}; const n = P.seg(opt.seg || 10), m = pts.length; if (m < 2) return;
      const rings = pts.map((p, i) => {
        const t = unit3(sub3(pts[Math.min(m - 1, i + 1)], pts[Math.max(0, i - 1)])) || [0, 0, 1], [u, v] = axisFrame(t, opt.side);
        return circle3(p, u, v, r, r, n);
      });
      P.loft(rings, col, {crease: 50, foot: false});
    };
    P.surf = (fn, nu, nv, col, center, foot) => {
      nu = P.seg(nu); nv = Math.max(3, P.seg(nv)); const grid = [];
      for (let k = 0; k <= nv; k++) { const row = []; for (let i = 0; i < nu; i++) row.push(W3(fn(i / nu, k / nv))); grid.push(row); }
      const s0 = ctx.solid.count;
      if (!surface(ctx.solid, grid, col, W3(center))) { miss(fin3(grid)); return; }
      tagMaterials(ctx.solid, s0);
      if (foot && toZ(0) < ctx.base + 1.5) ctx.foot.push(foot.map(toItem));
    };
    P.blob = (c, r, col, opt) => {   // an ellipsoid; opt.floor flattens it below that height
      opt = opt || {}; const fl = opt.floor;
      P.surf((u, v) => {
        const a = u * Math.PI * 2, b = v * Math.PI, sb = Math.sin(b); let z = c[2] - Math.cos(b) * r[2];
        if (fl !== undefined && z < fl) z = fl;
        return [c[0] + Math.cos(a) * sb * r[0], c[1] + Math.sin(a) * sb * r[1], z];
      }, opt.nu || 14, opt.nv || 7, col, c, opt.foot);
    };
    P.basin = (outer, z0, z1, hole, prof, col, inCol) => {   // a slab with a basin sunk into it (sinks, baths, trays)
      const hb = bbox(hole), lim = Math.min(hb.x1 - hb.x0, hb.y1 - hb.y0) / 2 * .85;
      P.loft([outer.map(p => [p.x, p.y, z0]), outer.map(p => [p.x, p.y, z1])], col, {top: false});
      if (!holedTop(ctx.solid, outer, hole, toZ(z1), col, W2)) miss(fin2(outer) && fin2(hole));
      P.loft(prof.map(([d, z]) => { d = Math.min(d, lim); return (d > .01 ? (hole.ins ? hole.ins(d) : inset(hole, d)) : hole).map(p => [p.x, p.y, z]); }), inCol, {inside: true, foot: false});
    };
    P.glass = (pts, z0, z1) => { if (!prism(ctx.glass, pts.map(W2), toZ(z0), toZ(z1), C.glass)) miss(fin2(pts) && isFinite(z0) && isFinite(z1)); };
    P.disc = (cx, cy, r, z, col, ry) => { if (!flat(ctx.solid, ellipse(cx, cy, r, ry || r, P.seg(16)).map(W2), toZ(z), col)) miss([cx, cy, r, z].every(isFinite)); };
    P.quad = (pts, col, nl) => {   // one flat four-sided face (marks on a face, like pegboard holes), facing nl in the object's coordinates
      const q = pts.map(W3), a = W3(pts[0]), b = W3([pts[0][0] + nl[0], pts[0][1] + nl[1], pts[0][2] + nl[2]]), nn = unit3(sub3(b, a)); if (!nn) return;
      ctx.solid.quad(q[0], q[1], q[2], q[3], nn, col);
    };
    P.child = (dx, dy, deg) => { const a = (deg || 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); return makeKit(ctx, p => toItem({x: dx + p.x * c - p.y * s, y: dy + p.x * s + p.y * c}), toZ); };
    P.map = fn => makeKit(ctx, p => toItem(fn(p)), toZ);
    P.zmap = fn => makeKit(ctx, toItem, z => toZ(fn(z)));   // the same kit with heights mapped (stretching an object to a new height)
    P.only = pts => { ctx.foot.length = 0; ctx.foot.push(pts.map(toItem)); ctx.locked = true; };
    P.pad = (pts, alpha) => { ctx.pad = {pts: pts.map(toItem), alpha}; };
    P.noPad = () => { ctx.pad = false; };
    return P;
  }
  const ROUND = {rtable: 1, spiral: 1, beanbag: 1, plant: 1, markfrost: 1};
  /* after an object is built: contact shadows where it meets its floor, and a faint pad under it */
  /* a wall graphic: a picture (an SVG from the editor, model.graphics[it.gid].src) hung flat on a wall, it.h cm in front of it, it.zH cm
   * tall from it.zE up. Its picture is a face built with the wall panels (cut out where it's see-through); the object itself is only the
   * corners of its box, as triangles with no area: nothing to see, but enough to outline it, point at it and move it */
  function wallGraphic(it, xf, model, solid, faces, defs) {
    const g = model.graphics && model.graphics[it.gid], w = +it.w, d = clamp(+it.h || .5, .05, 30), H = Math.max(1, hgt(it, w)), z0 = Math.max(0, elv(it, 0));
    const a = xf({x: 0, y: 0}), ux = xf({x: 1, y: 0}), ny = xf({x: 0, y: 1}), id = 'gfx:' + it.id;
    faces.push({f: id, o: xf({x: -w / 2, y: -d / 2}), u: {x: ux.x - a.x, y: ux.y - a.y}, n: {x: ny.x - a.x, y: ny.y - a.y}, rects: [[0, w, z0, z0 + H]], t: d, item: it.id});
    defs[id] = {type: 'graphic', img: g && typeof g.src === 'string' ? g.src : null, imgW: w, imgH: H, oz: z0, col: g && /^#?[0-9a-f]{6}$/i.test(String(g.col || '')) ? g.col : '#9a9a9a', sheen: .08, t: d};
    const c = (x, y, z) => { const q = xf({x, y}); return [q.x, z, q.y]; }, k = [];
    for (const z of [z0, z0 + H]) for (const [x, y] of [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]]) k.push(c(x, y, z));
    for (let i = 0; i < 8; i += 2) solid.tri(k[i], k[i], k[i + 1], [0, 1, 0], C.wall);
  }
  function finishItem(ctx, it) {
    const z = ctx.base > 0 ? ctx.base + .3 : .95;
    const small = ctx.q < .6 ? 60 : .3;   // with many objects, legs and castors leave no shadow of their own; the pad stays
    const fp = ctx.foot.map(pts => ({pts, b: bbox(pts), a: Math.abs(area2(pts))})).filter(f => f.a > small).sort((p, q) => q.a - p.a), kept = [];
    for (const f of fp) { if (kept.some(k => f.b.x0 >= k.b.x0 - 1 && f.b.x1 <= k.b.x1 + 1 && f.b.y0 >= k.b.y0 - 1 && f.b.y1 <= k.b.y1 + 1)) continue; kept.push(f); }
    for (const f of kept) softShadow(ctx.shade, f.pts.map(ctx.xf), clamp(Math.sqrt(f.a) * .3, 2.5, 11), .3, z, true, ctx.q);
    if (ctx.pad === false) return;
    const w = +it.w, h = +it.h, big = kept.length ? kept[0].a : 0;
    if (!ctx.pad && !(ctx.foot.length && big < .55 * w * h)) return;
    const pts = ctx.pad ? ctx.pad.pts : ROUND[it.type] || (it.type === 'custom' && it.shape === 'cyl') ? ellipse(0, 0, w * .45, h * .45, 20) : rrect(-w * .46, -h * .46, w * .46, h * .46, Math.min(w, h) * .12, 3);
    softShadow(ctx.shade, pts.map(ctx.xf), clamp(Math.min(w, h) * .12, 6, 18), ctx.pad ? ctx.pad.alpha : .11, z - .05, true, ctx.q);
  }

  /* ---------- desks and tables, with chairs or without: where the top sits in the footprint (index.html has the same) ---------- */
  const OVAL_N = 2.6, OVAL_OUT = (w, h) => Math.min(30, Math.min(w, h) * .17);
  const ldeskArms = (w, h, t) => t === 'grandder' ? {dm: Math.min(60, h * .6), rw: Math.min(60, w * .6)}   // the Grandder: both sides 60 cm (24 in) deep
    : {dm: clamp(h * .375, Math.min(30, h * .5), Math.min(80, h * .8)), rw: clamp(w * .375, Math.min(30, w * .5), Math.min(80, w * .8))};
  function tableRect(t, w, h, on) {
    if (!on) return {x0: -w / 2, y0: -h / 2, x1: w / 2, y1: h / 2};
    if (t === 'table') { const ty = Math.min(42, h * .28) * .55; return {x0: -w / 2, y0: -h / 2 + ty, x1: w / 2, y1: h / 2 - ty}; }
    if (t === 'rtable') { const R0 = Math.min(w, h) / 2, rt = R0 - Math.min(40, R0 * .42) * .55; return {x0: -rt, y0: -rt, x1: rt, y1: rt}; }
    if (t === 'desk') return {x0: -w / 2, y0: -h / 2, x1: w / 2, y1: -h / 2 + h * .64};
    if (t === 'oval' || t === 'napa') { const o = OVAL_OUT(w, h); return {x0: -w / 2 + o, y0: -h / 2 + o, x1: w / 2 - o, y1: h / 2 - o}; }
    return {x0: -w / 2, y0: -h / 2, x1: w / 2, y1: h / 2};
  }
  function ovalPts(a, b, n) { const out = []; for (let i = 0; i < n; i++) { const t = i / n * Math.PI * 2, c = Math.cos(t), s = Math.sin(t); out.push({x: a * Math.sign(c) * Math.pow(Math.abs(c), 2 / OVAL_N), y: b * Math.sign(s) * Math.pow(Math.abs(s), 2 / OVAL_N)}); } return out; }
  const ovalEdge = (a, b, x) => b * Math.pow(Math.max(0, 1 - Math.pow(Math.min(1, Math.abs(x) / a), OVAL_N)), 1 / OVAL_N);
  const trackEdge = (a, b, x) => { const r = Math.min(a, b), u = Math.abs(x) - (a - r); return u <= 0 ? b : b - r + Math.sqrt(Math.max(0, r * r - u * u)); };   // a racetrack: straight sides, round ends
  function ovalChairs(w, h, t = 'oval') {   // facing the table = toward -y before turning, as in the plan
    const r = tableRect(t, w, h, true), a = (r.x1 - r.x0) / 2, b = (r.y1 - r.y0) / 2, o = OVAL_OUT(w, h), cd = clamp(o + 20, 26, 52), cw = clamp(cd * .95, 26, 50), out = [], edge = t === 'napa' ? trackEdge : ovalEdge;
    if (!(a > 5 && b > 5)) return out;
    const run = 2 * a * .72, n = Math.max(1, Math.round(run / 68)), sp = n > 1 ? Math.min(72, run / (n - 1)) : 0;
    for (let i = 0; i < n; i++) { const x = (i - (n - 1) / 2) * sp, y = edge(a, b, x) + o - cd / 2; out.push({x, y, deg: 0, cw, cd}, {x, y: -y, deg: 180, cw, cd}); }
    if (2 * b > cw * 1.15) out.push({x: a + o - cd / 2, y: 0, deg: 270, cw, cd}, {x: -(a + o - cd / 2), y: 0, deg: 90, cw, cd});
    return out;
  }
  function ldeskChair(w, h, t) { const {dm, rw} = ldeskArms(w, h, t), cd = clamp(Math.min(w - rw, h - dm) * .5, 26, 48), k = cd * .36; return {x: w / 2 - rw - k, y: -h / 2 + dm + k, cw: cd, cd}; }

  /* ---------- shared pieces ---------- */
  const hgt = (it, d) => +it.zH > 0 ? +it.zH : d;   // the height set in the editor, else a typical one
  const elv = (it, d) => Number.isFinite(+it.zE) && it.zE !== null && it.zE !== undefined ? +it.zE : d;
  const zs = (P, k, z0) => Math.abs(k - 1) < 1e-6 ? P : P.zmap(z => (z0 || 0) + (z - (z0 || 0)) * k);   // stretch heights by k (from z0)
  /* the arc floor lamp's shape, for its model and for its light in renders: the base at the back of its footprint, the pole up to zc,
   * then a neck arching forward to the shade, which points down and a little forward (ax) */
  function lampShape(w, h, H) {
    const rb = clamp(Math.min(w, h) * .48, 6, 30), by = -h / 2 + rb + .3, sy = Math.max(by + 4, h / 2 - 12), R = sy - by, zc = Math.max(10, H - 32);
    const bez = t => { const a = (1 - t) ** 3, b = 3 * (1 - t) ** 2 * t, c = 3 * (1 - t) * t * t, d = t ** 3; return [0, (a + b) * by + c * (by + R * .9) + d * sy, a * zc + (b + c) * (H + 4) + d * (H - 9)]; };
    const neck = []; for (let i = 0; i <= 16; i++) neck.push(bez(i / 16));
    const end = neck[16], d = sub3(neck[16], neck[15]), ax = unit3([0, d[1] / Math.hypot(d[1], d[2]) + .55, d[2] / Math.hypot(d[1], d[2])]) || [0, 0, -1];
    return {rb, by, zc, neck, end, ax, light: [end[0] + ax[0] * 7, end[1] + ax[1] * 7, end[2] + ax[2] * 7]};
  }
  function pull(P, a, b, r) {   // a bar handle from a to b on a front face (y), standing proud of it
    const off = 2.4, rr = r || .6, A = [a[0], a[1] + off, a[2]], B = [b[0], b[1] + off, b[2]];
    P.tube(A, B, rr, C.handle, {seg: 8});
    if (P.fine) for (const [p, q] of [[a, A], [b, B]]) P.tube(p, q, rr * .7, C.handle, {seg: 6});
  }
  function sqLeg(P, x, y, s0, s1, z1, col) {   // a square leg, s0 wide at the floor and s1 at the top
    P.loft([rect(x - s0 / 2, y - s0 / 2, x + s0 / 2, y + s0 / 2).map(p => [p.x, p.y, 0]), rect(x - s1 / 2, y - s1 / 2, x + s1 / 2, y + s1 / 2).map(p => [p.x, p.y, z1])], col);
  }
  function faucet(P, x, y, z, reach, k) {   // a deck tap: base, riser and a spout arching over `reach` toward +y
    k = k || 1; const rise = 22 * k, r = 1.15 * k, R = Math.max(2.5 * k, reach / 2), zc = z + rise, pts = [[x, y, z + 1.5], [x, y, zc]];
    for (let i = 1; i <= 6; i++) { const a = Math.PI - i / 6 * Math.PI; pts.push([x, y + R + Math.cos(a) * R, zc + Math.sin(a) * R]); }
    pts.push([x, y + 2 * R, zc - 3 * k]);
    P.tube([x, y, z], [x, y, z + 2], 2.6 * k, C.chrome, {seg: 14});
    P.path(pts, r, C.chrome, {seg: 10, side: [1, 0, 0]});
    P.tube([x + 1.5 * k, y, z + rise * .45], [x + 6 * k, y - 1.5 * k, z + rise * .45 + 2 * k], .55 * k, C.chrome, {seg: 6});
  }
  /* base units: recessed plinth, carcass, drawer and door fronts with bar pulls, and a worktop.
   * o.cut keeps the carcass below o.cut.z inside a box, where a basin sits */
  function cabinet(P, w, h, o) {
    o = o || {};
    const top = o.top || 90, ct = o.ct || 4, body = top - ct, kick = o.kick === undefined ? 10 : o.kick, fy = h / 2 - 2.5, back = fy - 1.9, g = .3;
    const box = (x0, y0, x1, y1, z0, z1, col) => { if (x1 - x0 > .3 && y1 - y0 > .3 && z1 - z0 > .3) P(rect(x0, y0, x1, y1), z0, z1, col); };
    box(-w / 2 + .5, -h / 2, w / 2 - .5, back - 6, 0, kick, C.kick);
    const c = o.cut;
    if (!c) box(-w / 2, -h / 2, w / 2, back, kick, body, C.cab);
    else {
      box(-w / 2, -h / 2, w / 2, back, kick, c.z, C.cab);
      box(-w / 2, -h / 2, c.x0, back, c.z, body, C.cab); box(c.x1, -h / 2, w / 2, back, c.z, body, C.cab);
      box(c.x0, -h / 2, c.x1, c.y0, c.z, body, C.cab); box(c.x0, c.y1, c.x1, back, c.z, body, C.cab);
      if (c.mid) box(c.mid[0], c.y0, c.mid[1], c.y1, c.z, body, C.cab);
    }
    const nm = Math.max(1, Math.round(w / (o.mod || 60))), mw = w / nm, dz = o.drawer === false ? 0 : 15;
    for (let i = 0; i < nm; i++) {
      const x0 = -w / 2 + i * mw + g, x1 = -w / 2 + (i + 1) * mw - g, xc = (x0 + x1) / 2, L = Math.min((x1 - x0) * .45, 22);
      let zt = body - g;
      if (dz) { P.slab(rect(x0, back, x1, fy), zt - dz + g, zt, C.front, .35); pull(P, [xc - L / 2, fy, zt - dz / 2], [xc + L / 2, fy, zt - dz / 2]); zt -= dz; }
      const z0 = kick + g, z1 = zt - g;
      if (o.pair && x1 - x0 > 45) {
        P.slab(rect(x0, back, xc - g, fy), z0, z1, C.front, .35); P.slab(rect(xc + g, back, x1, fy), z0, z1, C.front, .35);
        for (const s of [-1, 1]) pull(P, [xc + s * 3.5, fy, z1 - 16], [xc + s * 3.5, fy, z1 - 5]);
      } else { P.slab(rect(x0, back, x1, fy), z0, z1, C.front, .35); pull(P, [xc - L / 2, fy, z1 - 5], [xc + L / 2, fy, z1 - 5]); }
    }
    if (!o.noTop) P.slab(rect(-w / 2, -h / 2, w / 2, h / 2), body, top, C.counterTop, .5);
  }
  /* a dining chair, centred, back toward -y; seat about 47 cm up */
  function diningChair(P, cw, cd) {
    const x = cw / 2 - 2.6, yb = -cd / 2 + 2.6, yf = cd / 2 - 2.6, seat = 43, top = 89, lean = 5, at = z => yb - lean * (z - seat) / (top - seat);
    for (const s of [-1, 1]) {
      P.tube([s * x, yf, 0], [s * x, yf, seat], [1.25, 1.65], C.woodDark, {seg: 8});
      P.tube([s * x, yb - 1.2, 0], [s * x, yb, seat], [1.25, 1.65], C.woodDark, {seg: 8});
      P.tube([s * x, yb, seat], [s * x, at(top), top], [1.65, 1.35], C.woodDark, {seg: 8});
    }
    P.slab(rrect(-cw / 2, -cd / 2 + 1, cw / 2, cd / 2, 3, P.cs), seat, seat + 2.8, C.wood, .9, {rb: .5});
    P.slab(rrect(-cw / 2 + 1.6, -cd / 2 + 3.2, cw / 2 - 1.6, cd / 2 - 1.2, 4, P.cs), seat + 2.8, seat + 4.8, C.pad, 1.4, {dome: .5});
    const z0 = 64, z1 = top - 1, y0 = at(z0);
    P.slab(rrect(-x - .6, y0 - 1.2, x + .6, y0 + 1.2, 1, P.cs), z0, z1, C.wood, 1, {rb: .8, lean: at(z1) - y0});
    P.tube([-x, at(50), 50], [x, at(50), 50], .9, C.woodDark, {seg: 6});
  }
  /* an office chair, centred, back toward -y: five-star base on castors, gas lift, padded seat and back, armrests */
  function officeChair(P, cw, cd) {
    const R = Math.min(29, Math.max(cw, cd) * .6);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5 + .25) * Math.PI * 2, ex = Math.cos(a) * R, ey = Math.sin(a) * R;
      P.tube([0, 0, 10], [ex * .97, ey * .97, 7.5], [2.4, 1.4], C.dark, {seg: 8});
      if (P.fine) P.tube([ex - Math.sin(a) * 1.6, ey + Math.cos(a) * 1.6, 3.2], [ex + Math.sin(a) * 1.6, ey - Math.cos(a) * 1.6, 3.2], 3.1, C.ink, {seg: 10, foot: ellipse(ex, ey, 2.5, 2.5, 8)});
      else P(ellipse(ex, ey, 2.5, 2.5, 6), 0, 6, C.ink);
      P.tube([ex, ey, 6], [ex, ey, 8], .8, C.dark, {seg: 6});
    }
    P.tube([0, 0, 8], [0, 0, 26], [3.4, 3], C.dark, {seg: 14});
    P.tube([0, 0, 26], [0, 0, 43], 1.7, C.chrome, {seg: 10});
    P.slab(rrect(-11, -11, 11, 11, 3, P.cs), 41.5, 44, C.dark, .6);
    P.slab(rrect(-cw / 2, -cd / 2 + 2, cw / 2, cd / 2, 7, P.cs), 44, 50, C.chair, 2.8, {rb: 1.5, dome: .7});
    P.path([[0, -6, 43], [0, -cd / 2, 45], [0, -cd / 2 - 3, 52], [0, -cd / 2 - 3.5, 62]], 1.8, C.dark, {seg: 8, side: [1, 0, 0]});
    P.slab(rrect(-cw / 2 + 2, -cd / 2 - 5.5, cw / 2 - 2, -cd / 2 - .5, 5, P.cs), 54, 97, C.chair, 2.4, {rb: 2.4, lean: -5});
    for (const s of [-1, 1]) {
      const x = s * (cw / 2 - 1.5);
      P.tube([x, -3, 45], [x, -3, 64.5], 1.1, C.dark, {seg: 8});
      P.slab(rrect(x - 2.6, -13, x + 2.6, 8, 2.4, P.cs), 64, 67, C.ink, 1.1, {rb: .6});
    }
  }

  /* ---------- people, for scale ----------
   * Built standing up in their own coordinates (facing +y, the feet's direction), then fitted to the
   * object's footprint in the plan. Proportions are fractions of the person's height (H). Each part
   * carries its extent (x0..z1), which is what fits it to the plan. */
  const BODY = {
    male: {H: 175, sh: 19, hip: 16, armW: 8.5, armD: 9.5, legW: 13, legD: 14.5, chD: 23, longHair: false},
    female: {H: 163, sh: 16.5, hip: 17, armW: 7.5, armD: 8.5, legW: 12.5, legD: 14, chD: 21, longHair: true},
  };
  function personParts(pose, style, height) {
    const B = BODY[style] || BODY.male, H = clamp(+height || B.H, 50, 250), k = H / B.H, out = [];
    const sh = B.sh * k, hip = B.hip * k, aw = B.armW * k, ad = B.armD * k, lw = B.legW * k, ld = B.legD * k, cd = B.chD * k, lx = hip * .52;
    const add = (q, pts) => {
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const p of pts) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); z0 = Math.min(z0, p[2]); z1 = Math.max(z1, p[2]); }
      out.push(Object.assign(q, {x0, x1, y0, y1, z0, z1}));
    };
    const blob = (c, r, col) => add({k: 'blob', c, r, col}, [[c[0] - r[0], c[1] - r[1], c[2] - r[2]], [c[0] + r[0], c[1] + r[1], c[2] + r[2]]]);
    const limb = (a, b, ra, rb, col) => add({k: 'limb', a, b, ra, rb, col}, [].concat(...(capsuleRings(a, b, ra, rb, 8, 2, [1, 0, 0]) || [[a, b]])));
    const slab = (x0, x1, y0, y1, z0, z1, col, r) => add({k: 'slab', r: r || 0, col}, [[Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1)], [Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1)]]);
    const tube = (a, b, r, col, seg) => { const t = unit3(sub3(b, a)) || [0, 0, 1], [u, v] = axisFrame(t); add({k: 'tube', a, b, r, col, seg}, [...circle3(a, u, v, r, r, 12), ...circle3(b, u, v, r, r, 12)]); };
    const both = fn => { fn(-1); fn(1); };
    const shoe = (cx, y0, y1, z) => slab(cx - lw * .4, cx + lw * .4, y0, y1, z, z + .041 * H, C.shoes, lw * .36);
    const head = (cy, zn) => {   // zn: top of the shoulders; the head reaches zn + .182 H
      limb([0, cy - .004 * H, zn - .025 * H], [0, cy, zn + .07 * H], [.03 * H, .032 * H], [.029 * H, .031 * H], C.skin);
      blob([0, cy + .006 * H, zn + .114 * H], [.05 * H, .06 * H, .064 * H], C.skin);
      blob([0, cy + .066 * H, zn + .088 * H], [.008 * H, .012 * H, .013 * H], C.skin);   // nose: shows which way they face
      blob([0, cy - .006 * H, zn + .128 * H], [.055 * H, .064 * H, .054 * H], C.hair);
      if (B.longHair) blob([0, cy - .03 * H, zn + .07 * H], [.05 * H, .028 * H, .09 * H], C.hair);
    };
    const torso = (cy, zb) => {   // zb: crotch. Rings: height, half width, half depth, forward offset
      const rings = [[zb - .012 * H, hip * .98, cd * .4, -cd * .02], [zb + .05 * H, hip, cd * .43, -cd * .02], [zb + .09 * H, hip * .96, cd * .42, -cd * .02], [zb + .09 * H, hip * .96, cd * .42, -cd * .02],
        [zb + .17 * H, sh * .84, cd * .42, 0], [zb + .26 * H, sh * .97, cd * .49, 0], [zb + .315 * H, sh, cd * .47, -cd * .02], [zb + .338 * H, sh * .93, cd * .4, -cd * .03], [zb + .348 * H, sh * .6, cd * .25, -cd * .03]];
      const pts = []; for (const [z, hw, hd, oy] of rings) pts.push([-hw, cy + oy - hd, z], [hw, cy + oy + hd, z]);
      add({k: 'torso', cy, rings, cols: [C.pants, C.pants, C.pants, C.shirt, C.shirt, C.shirt, C.shirt, C.shirt]}, pts);
      return zb + .348 * H;
    };
    const arm = (s, sh0, el, wr) => {   // shoulder, elbow and wrist points; sleeves to the wrist, then a hand
      limb(sh0, el, [aw * .5, ad * .5], [aw * .43, ad * .45], C.shirt);
      limb(el, wr, [aw * .43, ad * .45], [aw * .36, ad * .38], C.shirt);
      const d = unit3(sub3(wr, el)) || [0, 0, -1];
      blob([wr[0] + d[0] * .04 * H, wr[1] + d[1] * .04 * H, wr[2] + d[2] * .04 * H], [aw * .36, ad * .34, .045 * H], C.skin);
    };
    if (pose === 'standing' || pose === 'walking') {
      const walk = pose === 'walking';
      both(s => {
        const cx = s * lx, ya = walk ? (s < 0 ? .12 * H : -.11 * H) : 0, yk = ya * .5;
        limb([cx, 0, .47 * H], [cx, yk, .265 * H], [lw * .5, ld * .5], [lw * .43, ld * .44], C.pants);
        limb([cx, yk, .265 * H], [cx, ya, .055 * H], [lw * .42, ld * .43], [lw * .35, ld * .37], C.pants);
        shoe(cx, ya - (walk ? .035 : .03) * H, ya + (walk ? .115 : .12) * H, 0);
        const x = s * (sh + aw / 2), yh = walk ? (s < 0 ? -.09 * H : .1 * H) : .012 * H;
        arm(s, [x, 0, .8 * H], [s * (sh + aw * .42), yh * .45, .635 * H], [s * (sh + aw * .3), yh, .49 * H]);
      });
      head(0, torso(0, .47 * H));
    } else {   // sitting, on a chair or in a wheelchair
      const wc = pose === 'wheelchair', zs = wc ? 48 : .255 * H, zf = wc ? 12 : 0, cy = -.055 * H;
      const knee = .215 * H, zk = Math.max(zs + .03 * H, zf + .27 * H);
      both(s => {
        const cx = s * lx;
        limb([cx, -.07 * H, zs + .045 * H], [cx, knee - .035 * H, zs + .045 * H], [lw * .5, .045 * H], [lw * .43, .042 * H], C.pants);
        limb([cx, knee - .04 * H, zk], [cx, knee - .04 * H, zf + .055 * H], [lw * .42, ld * .42], [lw * .35, ld * .37], C.pants);
        shoe(cx, knee - .09 * H, knee + .06 * H, zf);
      });
      const zt = torso(cy, zs + .01 * H), za = zs + .01 * H;
      both(s => { const x = s * (sh + aw / 2); arm(s, [x, cy, zt - .02 * H], [x * .97, cy + .012 * H, za + .165 * H], [x * .9, .13 * H, za + .15 * H]); });
      head(cy + .01 * H, zt);
      if (wc) {   // the chair: seat, back, push handles, armrests, big wheels, casters and footrests
        const sx = hip + 4, back = cy - cd / 2 - 2, front = .17 * H, wr = 30, wy = back + 24, foot0 = knee - .1 * H, foot1 = knee + .07 * H;
        slab(-sx, sx, back, front, zs - 5, zs, C.chair, 1.5);
        slab(-sx, sx, back - 3, back, zs - 5, zs + 40, C.chair, 1);
        both(s => {
          tube([s * (sx - 1), back - 2, zs + 38], [s * (sx - 1), back - 11, zs + 40], 1.4, C.chair, 8);
          slab(s * sx, s * (sx + 3), back, front - 8, zs + 20, zs + 23, C.chair, 1);
          tube([s * (sx + 1.5), front - 10.5, zs], [s * (sx + 1.5), front - 10.5, zs + 20], 1.2, C.steel, 8);
          tube([s * (sx + 3.5), wy, wr], [s * (sx + 6.5), wy, wr], wr, C.ink, 26);
          tube([s * (sx + 3.3), wy, wr], [s * (sx + 6.7), wy, wr], wr - 4.5, C.steel, 24);
          tube([s * (sx + 6.5), wy, wr], [s * (sx + 8.5), wy, wr], 3, C.steel, 10);
          tube([s * (sx - 4), front + 4, 7], [s * (sx - 1), front + 4, 7], 7, C.ink, 14);
          tube([s * (sx - 2.5), front + 4, 7], [s * (sx - 2.5), front - 1, zs - 5], 1, C.steel, 6);
          tube([s * (sx - 2.5), front, zs - 5], [s * (sx - 2.5), foot0 + 2, zf], 1.2, C.steel, 6);
          slab(s * 1.5, s * (sx - 2), foot0, foot1, zf - 3, zf, C.chair, .8);
        });
      }
    }
    return out;
  }
  function person(P, w, h, it, pose) {
    const parts = personParts(pose, it.style === 'female' ? 'female' : 'male', it.height);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const q of parts) { x0 = Math.min(x0, q.x0); x1 = Math.max(x1, q.x1); y0 = Math.min(y0, q.y0); y1 = Math.max(y1, q.y1); }
    const kx = w / (x1 - x0), ky = h / (y1 - y0), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;   // fit to the footprint drawn in the plan
    const Q = P.map(p => ({x: (p.x - cx) * kx, y: (p.y - cy) * ky}));
    for (const q of parts) {
      if (q.k === 'blob') Q.blob(q.c, q.r, q.col, q.r[2] > 5 ? {nu: 18, nv: 10} : {nu: 12, nv: 6});
      else if (q.k === 'limb') Q.limb(q.a, q.b, q.ra, q.rb, q.col, [1, 0, 0]);
      else if (q.k === 'tube') Q.tube(q.a, q.b, q.r, q.col, {seg: q.seg});
      else if (q.k === 'slab') Q.slab(rrect(q.x0, q.y0, q.x1, q.y1, q.r, P.cs), q.z0, q.z1, q.col, Math.min(q.r * .6, (q.z1 - q.z0) * .5));
      else if (q.k === 'torso') Q.loft(q.rings.map(([z, hw, hd, oy]) => rrect(-hw, q.cy + oy - hd, hw, q.cy + oy + hd, Math.min(hw, hd) * .85, P.cs).map(p => [p.x, p.y, z])), q.cols[0], {bands: q.cols, topCol: C.shirt, bottom: true});
    }
    P.pad(ellipse(0, 0, w * .34, h * .34, 16), .12);
  }

  /* ---------- sofas and beds ---------- */
  function sofa(P, w, h, seats) {   // seat 45 cm up, arms 63, back 82 (typical sizes)
    const lh = 12, b = clamp(Math.min(h * .3, 25) * .72, 11, 19), a = clamp(Math.min(w * .13, 22) * .85, 9, 20), seat = 45, armH = 63, backH = 82;
    const sx0 = -w / 2 + a, sx1 = w / 2 - a, sy0 = -h / 2 + b;
    const legs = [[-w / 2 + 5, -h / 2 + 5], [w / 2 - 5, -h / 2 + 5], [-w / 2 + 5, h / 2 - 5], [w / 2 - 5, h / 2 - 5]];
    if (w > 190) legs.push([0, -h / 2 + 5], [0, h / 2 - 5]);
    for (const [x, y] of legs) P.tube([x, y, 0], [x, y, lh + 1], [1.2, 1.9], C.legs, {seg: 8});
    P.slab(rrect(sx0 - 1, sy0 - 1, sx1 + 1, h / 2 - .5, 3, P.cs), lh, 34, C.fabric, 2.5, {rb: 2});
    for (const s of [-1, 1]) {
      const x0 = s < 0 ? -w / 2 : sx1 - .5, x1 = s < 0 ? sx0 + .5 : w / 2;
      P.slab(rrect(x0, -h / 2 + 1, x1, h / 2, Math.min(4.5, a * .4), P.cs), lh, armH, C.fabric, Math.min(a * .48, 9), {rb: 2.5});
    }
    P.slab(rrect(-w / 2 + .5, -h / 2, w / 2 - .5, sy0 + 1, 4, P.cs), lh, backH - 6, C.fabric, Math.min(b * .45, 7), {rb: 2.5});
    const iw = sx1 - sx0, n = seats || (iw > 150 ? 3 : iw > 90 ? 2 : 1), cw = iw / n, bc = clamp(h * .19, 12, 18);
    for (let i = 0; i < n; i++) {
      const x0 = sx0 + i * cw + .4, x1 = x0 + cw - .8;
      P.slab(rrect(x0, sy0 + bc - 4, x1, h / 2 - .5, 5, P.cs), 33, seat, C.cushion, 4.5, {rb: 2.5, dome: 1.2});
      P.slab(rrect(x0, sy0, x1, sy0 + bc, 5, P.cs), seat - 2, backH, C.cushion, 6.5, {rb: 2.5, dome: 1.4, lean: -6});
    }
  }

  const ITEM = {
    standing(P, w, h, it) { person(P, w, h, it, 'standing'); },
    walking(P, w, h, it) { person(P, w, h, it, 'walking'); },
    sitting(P, w, h, it) { person(P, w, h, it, 'sitting'); },
    wheelchair(P, w, h, it) { person(P, w, h, it, 'wheelchair'); },
    stairs(P, w, h, it, H) {   // light risers, wooden treads with a nosing, and a handrail on balusters
      const n = clamp(Math.round(it.steps || h / 25), 2, 60), st = h / n, rise = H / n, tt = Math.min(3, rise * .22), nose = Math.min(2.5, st * .12);
      for (let i = 0; i < n; i++) {
        const y0 = h / 2 - (i + 1) * st, y1 = h / 2 - i * st, top = (i + 1) * rise;
        P(rect(-w / 2, y0, w / 2, y1), 0, top - tt, C.riser);
        P.slab(rect(-w / 2, y0, w / 2, i ? y1 + nose : y1), top - tt, top, C.tread, .6);
      }
      const rail = 88;
      if (w >= 50) for (const sx of w >= 140 ? [-1, 1] : [1]) {
        const x = sx * (w / 2 - 4), last = Math.min(n - 1, Math.floor((H - rail - 4) / rise) - 1);
        if (last < 1) break;
        for (let i = 0; i <= last; i++) {
          const y = h / 2 - (i + .5) * st, z = (i + 1) * rise, post = i === 0 || i === last;
          if (post || P.fine) P.tube([x, y, z], [x, y, z + rail], post ? 2 : .8, post ? C.rail : C.dark, {seg: post ? 10 : 6});
        }
        P.tube([x, h / 2 - .5 * st + 3, rise + rail + 1.5 - 3 * rise / st], [x, h / 2 - (last + .5) * st, (last + 1) * rise + rail + 1.5], 2.4, C.rail, {seg: 10});
      }
      P.only(rect(-w / 2, -h / 2, w / 2, h / 2));
    },
    spiral(P, w, h, it, H) {   // a centre pole, wedge treads, a baluster at each tread and a rail winding up
      const r = Math.min(w, h) / 2, n = 12, rise = H / (n + 1), rail = 88, step = 25;
      P.tube([0, 0, 0], [0, 0, H], clamp(r * .07, 3, 7), C.dark, {seg: 16});
      P(ellipse(0, 0, r * .22, r * .22, P.seg(20)), 0, 1.2, C.dark);
      const at = (deg, rr, z) => { const a = deg * Math.PI / 180; return [Math.cos(a) * rr, Math.sin(a) * rr, z]; };
      const rp = [];
      for (let k = 0; k < n; k++) {
        const a0 = -90 + k * step, a1 = a0 + step, z = (k + 1) * rise, pts = [{x: 0, y: 0}], m = Math.max(3, P.seg(5));
        for (let j = 0; j <= m; j++) { const a = (a0 + (a1 - a0) * j / m) * Math.PI / 180; pts.push({x: Math.cos(a) * r, y: Math.sin(a) * r}); }
        P(pts, z - 4, z, C.tread);
        if (z + rail < H - 4) { P.tube(at(a0 + step / 2, r - 3, z), at(a0 + step / 2, r - 3, z + rail), .8, C.dark, {seg: 6}); for (let j = 0; j < 3; j++) rp.push(at(a0 + step * (j / 3 + 1 / 6), r - 3, z + rail + rise * (j / 3 - 1 / 3))); }
      }
      if (rp.length > 2) P.path(rp, 2.2, C.rail, {seg: 8, side: [0, 0, 1]});
    },
    column(P, w, h, it, H) { P(rect(-w / 2, -h / 2, w / 2, h / 2), 0, H, C.ink); },
    counter(P, w, h, it) { cabinet(P, w, h, {top: hgt(it, 90)}); },
    ksink(P, w, h, it) {   // two bowls sunk into the worktop, as in the plan, and a tap between them at the back
      const top = hgt(it, 90), body = top - 4, m = Math.min(6, w * .06), bw = (w - 3 * m) / 2, by = -h / 2 + m + 5, bh = h - 2 * m - 5, d = clamp(Math.min(17.5, top - 18), 3, 17.5);
      const bowls = [[-w / 2 + m, -w / 2 + m + bw], [m / 2, m / 2 + bw]], edges = [-w / 2, 0, w / 2];
      cabinet(P, w, h, {top, ct: 4, noTop: true, cut: {x0: bowls[0][0], x1: bowls[1][1], y0: by, y1: by + bh, z: top - d - 3, mid: [bowls[0][1], bowls[1][0]]}});
      bowls.forEach(([x0, x1], i) => {
        const hole = rrect(x0, by, x1, by + bh, 5.5, Math.max(2, P.steps + 1));
        P.basin(rect(edges[i], -h / 2, edges[i + 1], h / 2), body, top, hole, [[0, top], [.5, top - 1], [1, top - d + 3], [2.6, top - d + .6], [4.2, top - d]], C.counterTop, C.steel);
        P.disc((x0 + x1) / 2, by + bh / 2, 2.2, top - d + .06, C.dark);
      });
      faucet(P, 0, -h / 2 + m * .7 + 1.5, top, Math.max(8, by + bh * .45 - (-h / 2 + m * .7 + 1.5)));
    },
    ssink(P, w, h, it) {   // one bowl sunk into the worktop, as in the plan, a tap behind it, and two doors under it
      const top = hgt(it, 90), body = top - 4, m = Math.min(6, w * .08), x0 = -w / 2 + m, x1 = w / 2 - m, by = -h / 2 + m + 5, bh = h - 2 * m - 5, d = clamp(Math.min(19, top - 18), 3, 19);
      cabinet(P, w, h, {top, ct: 4, noTop: true, pair: true, cut: {x0, x1, y0: by, y1: by + bh, z: top - d - 3}});
      const hole = rrect(x0, by, x1, by + bh, 5.5, Math.max(2, P.steps + 1));
      P.basin(rect(-w / 2, -h / 2, w / 2, h / 2), body, top, hole, [[0, top], [.5, top - 1], [1, top - d + 3], [2.6, top - d + .6], [4.2, top - d]], C.counterTop, C.steel);
      P.disc(0, by + bh / 2, 2.4, top - d + .06, C.dark);
      faucet(P, 0, -h / 2 + m * .7 + 1.5, top, Math.max(8, by + bh * .45 - (-h / 2 + m * .7 + 1.5)));
    },
    stove(P0, w, h, it) {   // a freestanding range: oven door with a window, knobs, steel hob, burners and cast-iron grates
      const P = zs(P0, hgt(it, 90) / 90), fy = h / 2 - 1.6, top = 88, k = Math.min(w, h);
      P(rect(-w / 2 + 1, -h / 2, w / 2 - 1, fy - 5), 0, 8, C.kick);
      P.slab(rrect(-w / 2, -h / 2, w / 2, fy, .8, P.cs), 8, top, C.appliance, .6);
      P.slab(rrect(-w / 2 + .4, fy, w / 2 - .4, h / 2, .8, P.cs), 9, 71, C.appliance, .8, {rb: .5});
      P(rect(-w / 2 + 8.5, h / 2 - .2, w / 2 - 8.5, h / 2 + .25), 27, 59, C.glassDark);
      pull(P, [-w / 2 + 6.5, h / 2, 65.5], [w / 2 - 6.5, h / 2, 65.5], .85);
      const nk = w >= 75 ? 6 : 4;
      for (let i = 0; i < nk; i++) { const x = -w / 2 + w * (i + .5) / nk; P.tube([x, fy, 79.5], [x, fy + 2.6, 79.5], 2.1, C.dark, {seg: 12}); }
      P.slab(rect(-w / 2, -h / 2 + 4, w / 2, h / 2), top, top + 1.8, C.steel, .5);
      P.slab(rrect(-w / 2, -h / 2, w / 2, -h / 2 + 4, .6, P.cs), top, top + 12, C.appliance, .8);
      const zb = top + 1.8;
      for (const [x, y, r] of [[-w / 4, -h / 2 + h * .3, k * .15], [w / 4, -h / 2 + h * .3, k * .11], [-w / 4, -h / 2 + h * .67, k * .11], [w / 4, -h / 2 + h * .67, k * .15]]) {
        P.tube([x, y, zb], [x, y, zb + 1], r * .8, C.dark, {seg: 16}); P.tube([x, y, zb + 1], [x, y, zb + 2.2], r * .45, C.ink, {seg: 14});
      }
      const zg = zb + 2.4, gb = Math.max(.8, k * .018);
      for (const s of [-1, 1]) {
        const x0 = s < 0 ? -w / 2 + 1.5 : .8, x1 = s < 0 ? -.8 : w / 2 - 1.5, y0 = -h / 2 + 5.5, y1 = h / 2 - 1.5, xm = (x0 + x1) / 2, ym = (y0 + y1) / 2;
        for (const q of [rect(x0, y0, x1, y0 + gb), rect(x0, y1 - gb, x1, y1), rect(x0, y0, x0 + gb, y1), rect(x1 - gb, y0, x1, y1), rect(xm - gb / 2, y0, xm + gb / 2, y1), rect(x0, ym - gb / 2, x1, ym + gb / 2)]) P(q, zg, zg + 1.2, C.ink);
      }
    },
    fridge(P0, w, h, it) {   // freezer drawer below, one door above (two, French style, when 80 cm or wider)
      const P = zs(P0, hgt(it, 180) / 180), H = 180, dy = h / 2 - 4.5, g = .35, zf = 66;
      P(rect(-w / 2 + 3, -h / 2 + 3, w / 2 - 3, dy - 3), 0, 2, C.dark);
      P.slab(rrect(-w / 2, -h / 2, w / 2, dy, 1.5, P.cs), 2, H, C.cab, 1.5);
      const door = (x0, x1, z0, z1) => P.slab(rrect(x0 + g, dy, x1 - g, h / 2, 1.2, P.cs), z0 + g, z1 - g, C.appliance, 1.5, {rb: 1});
      door(-w / 2, w / 2, 2, zf); pull(P, [-w * .3, h / 2, zf - 7], [w * .3, h / 2, zf - 7], .8);
      if (w >= 80) { door(-w / 2, 0, zf, H); door(0, w / 2, zf, H); for (const s of [-1, 1]) pull(P, [s * 3.5, h / 2, zf + 30], [s * 3.5, h / 2, zf + 75], .8); }
      else { door(-w / 2, w / 2, zf, H); pull(P, [w / 2 - 5.5, h / 2, zf + 30], [w / 2 - 5.5, h / 2, zf + 75], .8); }
    },
    washer(P0, w, h, it) {   // a front loader: control strip with display and dial, porthole door
      const P = zs(P0, hgt(it, 85) / 85), H = 85, fy = h / 2 - .5, r = Math.min(w, H) * .3, zc = 42;
      P(rect(-w / 2 + 3, -h / 2 + 3, w / 2 - 3, fy - 3), 0, 1.5, C.dark);
      P.slab(rrect(-w / 2, -h / 2, w / 2, fy, 1.5, P.cs), 1.5, H, C.appliance, 1.2);
      P(rect(-w * .02, fy - .2, w * .3, fy + .3), 75, 80.5, C.ink);
      P.tube([-w * .27, fy, 78], [-w * .27, fy + 2.4, 78], 3.4, C.steel, {seg: 16});
      P.tube([0, fy - .1, zc], [0, fy + 2.4, zc], r, C.chrome, {seg: 28});
      P.tube([0, fy + 2.2, zc], [0, fy + 3.2, zc], r * .74, C.glassDark, {seg: 24});
      P.slab(rect(r * .74, fy + 2.4, r * .97, fy + 4), zc - 4, zc + 4, C.steel, .4);
    },
    toilet(P, w, h) {   // tank with lid and flush button, a bowl on a tapering foot, seat and closed lid
      const th = h * .28, ry = (h - th) / 2, cy = -h / 2 + th + ry - 1, rx = w * .42, tw = Math.min(w, 46), ty1 = -h / 2 + th;
      P.slab(rrect(-tw / 2 + .5, -h / 2, tw / 2 - .5, ty1, 3, P.cs), 37, 76, C.porcelain, 2.5, {rb: 2});
      P.slab(rrect(-tw / 2, -h / 2, tw / 2, ty1 + .8, 3, P.cs), 76, 79, C.porcelain, 1.2, {rb: .6});
      P.tube([0, (-h / 2 + ty1) / 2, 79], [0, (-h / 2 + ty1) / 2, 79.7], 2.2, C.chrome, {seg: 14});
      P.lathe([[.5, 0], [.52, 12], [.6, 24], [.78, 31], [.94, 36], [1, 39]].map(([q, z]) => [q * rx, z]), C.porcelain, {cx: 0, cy, ry: ry / rx, seg: 24});
      P.slab(ellipse(0, cy + .4, rx * 1.01, ry * 1.01, P.seg(24)), 39, 41.2, C.porcelain, .8, {rb: .4});
      P.slab(ellipse(0, cy + .8, rx * .97, ry * .97, P.seg(24)), 41.2, 43.6, C.porcelain, 1.2, {dome: .5});
    },
    vanity(P, w, h, it) {   // a basin sunk into the top of a two-door cabinet, tap behind it
      const top = Math.max(30, hgt(it, 86)), body = top - 3, rx = Math.min(w * .36, 28), ry = h * .3, cy = h * .08, ty = -h / 2 + h * .14;
      cabinet(P, w, h, {top, ct: 3, kick: 10, drawer: false, pair: true, mod: Math.max(w, 1), noTop: true, cut: {x0: -rx - .5, x1: rx + .5, y0: cy - ry - .5, y1: cy + ry + .5, z: top - 17}});
      P.basin(rect(-w / 2, -h / 2, w / 2, h / 2), body, top, ellipse(0, cy, rx, ry, P.seg(28)), [[0, top], [.6, top - 1], [2.5, top - 7], [ry * .35, top - 12], [ry * .62, top - 13.5]], C.porcelain, C.porcelain);
      P.disc(0, cy, 1.8, top - 13.44, C.chrome);
      faucet(P, 0, ty, top, Math.max(5, cy - ry * .45 - ty), .7);
    },
    bathtub(P0, w, h, it) {   // built in: the rim, a deep rounded basin, the drain at the tap end
      const P = zs(P0, hgt(it, 56) / 56), top = 56, m = Math.min(7, h * .1), r = Math.min(w, h) * .28, d = 42;
      P.basin(rrect(-w / 2, -h / 2, w / 2, h / 2, 1.5, P.cs), 0, top, rrect(-w / 2 + m, -h / 2 + m, w / 2 - m, h / 2 - m, r, P.seg(5)),
        [[0, top], [1, top - 2], [3, top - 18], [7, top - d + 6], [11, top - d + 1.5], [14, top - d]], C.porcelain, C.porcelain);
      P.disc(-w / 2 + m + 11, 0, 2.6, top - d + .06, C.chrome);
      const x = -w / 2 + m * .5;
      P.path([[x, 0, top], [x, 0, top + 6], [x + m * .5 + 4, 0, top + 7.5], [x + m * .5 + 8, 0, top + 5]], 1.3, C.chrome, {seg: 10, side: [0, 1, 0]});
      for (const s of [-1, 1]) P.tube([x, s * 9, top], [x, s * 9, top + 4.5], 1.8, C.chrome, {seg: 10});
    },
    shower(P, w, h) {   // a shallow tray, a glass screen across part of the front, riser, arm and a round head
      const m = 4;
      P.basin(rrect(-w / 2, -h / 2, w / 2, h / 2, 1, P.cs), 0, 5, rrect(-w / 2 + m, -h / 2 + m, w / 2 - m, h / 2 - m, 2, P.cs), [[0, 5], [.4, 4.3], [2, 3.2], [3, 3]], C.porcelain, C.porcelain);
      P.disc(0, 0, Math.min(4, w * .05), 3.06, C.chrome);
      const gx = -w / 2 + Math.max(40, w * .62);
      P.glass(rect(-w / 2 + 1.5, h / 2 - 1.6, gx, h / 2 - .8), 5, 195);
      P(rect(-w / 2 + 1, h / 2 - 1.9, gx, h / 2 - .5), 195, 196.5, C.chrome);
      P(rect(-w / 2 + .3, h / 2 - 2.2, -w / 2 + 1.8, h / 2 - .2), 5, 196.5, C.chrome);
      const yw = -h / 2 + 2;
      P.tube([0, -h / 2, 105], [0, -h / 2 + 5, 105], 3.2, C.chrome, {seg: 14});
      P.tube([0, yw, 110], [0, yw, 200], 1.1, C.chrome, {seg: 8});
      P.tube([0, yw, 200], [0, yw + 22, 200], .9, C.chrome, {seg: 8});
      P.tube([0, yw + 26, 198.5], [0, yw + 26, 200.5], Math.min(11, w * .12), C.chrome, {seg: 20});
    },
    bed(P0, w, h, it) {   // headboard, wooden frame on a plinth, mattress, duvet with its folded top, a throw and pillows
      const H = hgt(it, 100), P = zs(P0, Math.min(1, H / 62)), hb = 7, y0 = -h / 2 + hb, m = Math.min(8, w * .06), ph = Math.min(40, h * .17), py = -h / 2 + m, yd = py + ph + m;
      P0.slab(rrect(-w / 2, -h / 2, w / 2, y0, 2.5, P.cs), 0, H, C.headboard, 3);
      P(rect(-w / 2 + 6, y0, w / 2 - 6, h / 2 - 6), 0, 8, C.legs);
      P.slab(rrect(-w / 2, y0 - .5, w / 2, h / 2, 2, P.cs), 8, 31, C.wood, 1.2, {rb: .8});
      P.slab(rrect(-w / 2 + 2.5, y0 + .5, w / 2 - 2.5, h / 2 - 2.5, 5, P.cs), 30, 53, C.mattress, 5, {rb: 3});
      if (h / 2 - yd > 30) {
        P.slab(rrect(-w / 2 + 1.2, yd, w / 2 - 1.2, h / 2 - 1.2, 6, P.cs), 39, 55.5, C.duvet, 6, {dome: 1.4});
        P.slab(rrect(-w / 2 + 1, yd - 1, w / 2 - 1, yd + 15, 4, P.cs), 46, 57.5, C.linen, 4.5);
        if (h / 2 - yd > 90) P.slab(rrect(-w / 2 + .4, h / 2 - 50, w / 2 - .4, h / 2 - 14, 4, P.cs), 42, 58, C.throw, 4.6);
      }
      const pill = (x0, x1) => P.slab(rrect(x0, py + 2, x1, py + ph, 9, P.cs), 53, 66, C.pillow, 5.5, {rb: 2.5, dome: 2.2, lean: -2.5});
      if (w >= 110) { const pw = (w - 3 * m) / 2; pill(-w / 2 + m, -w / 2 + m + pw); pill(m / 2, m / 2 + pw); } else pill(-w / 2 + m, w / 2 - m);
      P.only(rrect(-w / 2, -h / 2, w / 2, h / 2, 2, P.cs));
    },
    sofa(P, w, h, it) { sofa(zs(P, hgt(it, 82) / 82), w, h); },
    armchair(P, w, h, it) { sofa(zs(P, hgt(it, 82) / 82), w, h, 1); },
    chair(P, w, h, it) { diningChair(zs(P, hgt(it, 89) / 89), w, h); },   // a simple wooden chair: four legs, a padded seat, a slatted back (at the back)
    beanbag(P, w, h, it) {   // a lounger: a soft back rising behind a seat hollow, folds near the floor, a piped seam round its middle
      const Hb = hgt(it, clamp(Math.min(w, h) * .85, 35, 95)), rx = w / 2, ry = h / 2;
      const top = (X, Y) => { const t = clamp((.1 - Y) / .95, 0, 1), b = t * t * (3 - 2 * t); return Hb * (.46 + .54 * b) - Hb * .14 * Math.exp(-(X * X / .2 + (Y - .2) * (Y - .2) / .15)); };
      const at = (u, v, out) => {
        const a = u * Math.PI * 2, th = Math.PI * (1 - Math.cos(Math.PI * v)) / 2, zeta = (1 - Math.cos(th)) / 2;
        const rho = Math.sqrt(Math.sin(th)) * (1 + .03 * Math.sin(9 * a + 1.3) * Math.sin(th) * (1 - zeta)) + (out || 0), X = Math.cos(a) * rho, Y = Math.sin(a) * rho;
        return [X * rx, Y * ry, zeta * top(X, Y) * (1 + .025 * Math.sin(5 * a) * zeta * (1 - zeta))];
      };
      P.surf(at, 36, 22, C.beanbag, [0, 0, Hb * .35], ellipse(0, 0, rx * .82, ry * .82, 18));
      if (P.fine) { const n = 48, seam = []; for (let i = 0; i <= n; i++) seam.push(at(i / n, .5, .004)); P.path(seam, .55, C.seam, {seg: 6, side: [0, 0, 1]}); }
    },
    plant(P, w, h, it) {   // a leafy floor plant: a stone planter with soil, three stems, broad leaves turned up and out, cupped a little, drooping at the tips
      const H = Math.max(20, hgt(it, 120)), R = Math.min(w, h) / 2, sx = w / 2 / R, sy = h / 2 / R, Q = P.map(p => ({x: p.x * sx, y: p.y * sy}));
      const rp = clamp(R * .5, 6, 28), hp = clamp(H * .27, 8, 45), lip = Math.min(1.6, rp * .1), soil = hp - 2.4;
      P.lathe([[rp * .74, 0], [rp * .76, .8], [rp * .97, hp - 2.2], [rp, hp - 1.2], [rp, hp], [rp - lip, hp], [rp - lip, soil]], C.planter, {seg: 28, topCol: C.soil});
      const hash = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
      const nS = 3, nL = P.fine ? 15 : 8, Lmax = clamp(R * .78, 7, 40), stems = [], leaves = [];
      for (let i = 0; i < nS; i++) {
        const a0 = i * 2 * Math.PI / nS + .5, top = H * (.9 - .1 * i), reach = R * (.15 + .1 * i), r0 = rp * .2;
        const stem = s => {   // a point up stem i, s from the soil (0) to its top (1): leaning out, with a gentle bow
          const r = r0 + (reach - r0) * Math.pow(s, 1.3), a = a0 + .25 * Math.sin(s * 2.2 + i);
          return [Math.cos(a) * r, Math.sin(a) * r, soil + (top - soil) * s];
        };
        const pts = []; for (let k = 0; k <= 8; k++) pts.push(stem(k / 8));
        stems.push(pts);
        for (let j = 0; j < nL; j++) {   // leaves on the upper part of the stem, turning round it, smaller and more upright toward the top
          const s = .28 + .72 * j / (nL - 1), B = stem(s), phi = a0 + j * 2.4 + hash(i, j) * .6, el = .18 + .85 * s * s + .15 * hash(j, i + 7);
          const L = Math.min(Lmax * (1 - .4 * s * s) * (.82 + .3 * hash(j, i)), Math.max(5, (R - Math.hypot(B[0], B[1])) / Math.cos(Math.min(el, 1.2)) * .98));
          const W = L * .6, roll = (hash(i + 3, j) - .5) * 1.1;   // each leaf turned a little about its midrib
          const d = [Math.cos(phi) * Math.cos(el), Math.sin(phi) * Math.cos(el), Math.sin(el)], l0 = [-Math.sin(phi), Math.cos(phi), 0];
          const n0 = [d[1] * l0[2] - d[2] * l0[1], d[2] * l0[0] - d[0] * l0[2], d[0] * l0[1] - d[1] * l0[0]], cr = Math.cos(roll), sr = Math.sin(roll);
          const l = l0.map((v, k) => v * cr + n0[k] * sr), nrm = n0.map((v, k) => v * cr - l0[k] * sr);
          const half = s2 => W / 2 * Math.pow(Math.sin(Math.PI * Math.pow(s2, .8)), .85);   // broadest past the middle, like a fiddle-leaf fig
          const at = (u, v) => {
            const g = (1 - Math.cos(2 * Math.PI * u)) / 2, side = Math.sin(2 * Math.PI * u) >= 0 ? 1 : -1, lat = side * half(g) * (1 - v), al = 2 + g * L;
            const up = .12 * W * Math.pow(lat / (W / 2), 2) - .28 * L * g * g * Math.cos(el);   // edges curl up; the tip droops, more on flatter leaves
            return [B[0] + d[0] * al + l[0] * lat + nrm[0] * up, B[1] + d[1] * al + l[1] * lat + nrm[1] * up, B[2] + d[2] * al + l[2] * lat + nrm[2] * up];
          };
          leaves.push({B, d, nrm, at, col: C.leaves[(i * 5 + j) % C.leaves.length]});
        }
      }
      let zt = 0;   // the highest point of the leaves: everything above the soil is scaled so it ends at the plant's height
      for (const s of stems) zt = Math.max(zt, s[s.length - 1][2]);
      for (const f of leaves) for (let a = 0; a < 14; a++) for (let b = 0; b < 3; b++) zt = Math.max(zt, f.at(a / 14, b / 3)[2]);
      const k = zt > H ? (H - soil) / (zt - soil) : 1, G = Q.zmap(z => soil + (z - soil) * k);
      for (const pts of stems) G.path(pts, clamp(H / 230, .35, .9), C.stem, {seg: 6});
      for (const {B, d, nrm, at, col} of leaves) {
        if (P.fine) G.path([B, [B[0] + d[0] * 2.2, B[1] + d[1] * 2.2, B[2] + d[2] * 2.2]], clamp(H / 400, .2, .5), C.stem, {seg: 4});   // the leaf stalk
        G.surf(at, 14, 3, col, [B[0] - nrm[0] * 30, B[1] - nrm[1] * 30, B[2] - nrm[2] * 30]);
      }
    },
    table(P, w, h, it) {   // a top on tapered legs with an apron, and chairs along both long sides
      const on = it.chairs !== false, T = Math.max(12, hgt(it, 76)), c = Math.min(42, h * .28), ty = on ? c * .55 : 0, n = Math.max(1, Math.floor((w - 20) / 60)), cw = Math.min(44, (w - 20) / n - 8), cd = Math.max(c, 30);
      if (on) for (let i = 0; i < n; i++) {
        const cx = -w / 2 + (i + .5) * w / n;
        diningChair(P.child(cx, -h / 2 + cd / 2, 0), cw, cd); diningChair(P.child(cx, h / 2 - cd / 2, 180), cw, cd);
      }
      const y0 = -h / 2 + ty, y1 = h / 2 - ty, [wt, wl] = woods(it, C.wood, C.woodDark);
      P.slab(rrect(-w / 2, y0, w / 2, y1, 2, P.cs), T - 3, T, wt, .8, {rb: .5});
      P(rect(-w / 2 + 5, y0 + 5, w / 2 - 5, y1 - 5), Math.max(1, T - 11), T - 3, wl);
      for (const x of [-w / 2 + 5.5, w / 2 - 5.5]) for (const y of [y0 + 5.5, y1 - 5.5]) sqLeg(P, x, y, 3.6, 5.5, T - 3, wl);
    },
    rtable(P, w, h, it) {   // a round top on a pedestal, chairs around it
      const on = it.chairs !== false, T = Math.max(12, hgt(it, 76)), kz = (T - 3) / 73, R0 = Math.min(w, h) / 2, c = Math.min(40, R0 * .42), rt = on ? R0 - c * .55 : R0, n = Math.max(3, Math.min(8, Math.round(2 * Math.PI * rt / 60))), cw = Math.min(42, 2 * Math.PI * rt / n * .7), cd = Math.max(c, 30);
      if (on) for (let i = 0; i < n; i++) diningChair(P.child(0, 0, i * 360 / n).child(0, -R0 + cd / 2, 0), cw, cd);
      const [wt, wl] = woods(it, C.wood, C.woodDark);
      P.slab(ellipse(0, 0, rt, rt, P.seg(40)), T - 3, T, wt, .8, {rb: .5});
      zs(P, kz).lathe([[rt * .42, 0], [rt * .42, 2], [rt * .38, 3.2], [9, 4.5], [5.5, 10], [4.5, 62], [6.5, 69], [rt * .3, 72.2], [rt * .3, 73]], wl, {seg: 24});
    },
    desk(P, w, h, it) {   // a top on a steel frame, a monitor and keyboard, and an office chair pulled up to it
      const on = it.chairs !== false, dh = on ? h * .64 : h, y0 = -h / 2, y1 = -h / 2 + dh, top = Math.max(15, hgt(it, 76)), cw = Math.min(46, w * .4), ch = Math.min(44, h * .42), cy0 = -h / 2 + dh - ch * .35;
      P.slab(rrect(-w / 2, y0, w / 2, y1, 1.5, P.cs), top - 2.5, top, woods(it, C.wood, C.wood)[0], .8, {rb: .4});
      const lx = w / 2 - 4.5;
      for (const s of [-1, 1]) {
        for (const y of [y0 + 4.5, y1 - 4.5]) P.slab(rect(s * lx - 2, y - 2, s * lx + 2, y + 2), 0, top - 2.5, C.dark, .3);
        P(rect(s * lx - 1.5, y0 + 6.5, s * lx + 1.5, y1 - 6.5), top - 8, top - 2.5, C.dark);
      }
      P(rect(-lx + 2, y0 + 3, lx - 2, y0 + 6), top - 8, top - 2.5, C.dark);
      const mw = clamp(w * .45, 34, 62), mh = mw * .5625, my = y0 + 12;
      P.slab(rrect(-10, my - 7, 10, my + 7, 3, P.cs), top, top + 1.2, C.dark, .5);
      P.slab(rect(-2.4, my - 1.2, 2.4, my + 1.2), top + 1.2, top + 24, C.dark, .4);
      P.slab(rrect(-mw / 2, my + 1.2, mw / 2, my + 3.4, .8, P.cs), top + 12, top + 12 + mh, C.screen, .6, {rb: .6, lean: -1});
      if (dh > 40) {
        P.slab(rrect(-21, y1 - 22, 21, y1 - 8, 1.2, P.cs), top, top + 1.6, C.keys, .5, {rb: .3});
        if (w > 90) P.blob([28, y1 - 14, top], [3, 5, 1.8], C.keys, {floor: top, nu: 12, nv: 6});
      }
      if (on) officeChair(P.child(0, cy0 + ch / 2, 180), cw, ch);
    },
    wardrobe(P0, w, h, it) {   // carcass on a plinth, doors with shadow gaps and long bar handles
      const P = zs(P0, hgt(it, 200) / 200), H = 200, fy = h / 2, back = fy - 2, plinth = 8, n = w > 150 ? 3 : w > 70 ? 2 : 1, dw = w / n, g = .3;
      P(rect(-w / 2 + 1, -h / 2, w / 2 - 1, back - 4), 0, plinth, C.legs);
      P.slab(rect(-w / 2, -h / 2, w / 2, back), plinth, H, C.woodMid, .6);
      for (let i = 0; i < n; i++) {
        const x0 = -w / 2 + i * dw + g, x1 = x0 + dw - 2 * g, hx = (x0 + x1) / 2 < -.01 ? x1 - 4 : x0 + 4;
        P.slab(rect(x0, back, x1, fy), plinth + g, H - g, C.wood, .5, {rb: .3});
        pull(P, [n === 1 ? x1 - 4 : hx, fy, 92], [n === 1 ? x1 - 4 : hx, fy, 128], .7);
      }
    },
    box(P0, w, h, it) { const P = zs(P0, hgt(it, 45) / 45); P.slab(rect(-w / 2 + .4, -h / 2 + .4, w / 2 - .4, h / 2 - .4), 0, 40, C.box, .6); P.slab(rect(-w / 2, -h / 2, w / 2, h / 2), 36, 45, C.boxLid, .8, {rb: .3}); },
    bookshelf(P, w, h, it) {   // sides, back, a shelf about every 40 cm, and books of varying sizes (the same each time for a given shelf)
      const H = Math.max(10, hgt(it, 200)), t = 2, n = clamp(Math.round((H - t) / 40), 1, 15), sh = (H - t) / n, inner = H - t;
      P(rect(-w / 2, -h / 2, -w / 2 + t, h / 2), 0, H, C.wood); P(rect(w / 2 - t, -h / 2, w / 2, h / 2), 0, H, C.wood);
      P(rect(-w / 2 + t, -h / 2, w / 2 - t, -h / 2 + 1.2), 0, H, C.woodDark);
      for (let i = 0; i <= n; i++) { const z = i === n ? inner : i * sh; P(rect(-w / 2 + t, -h / 2, w / 2 - t, h / 2), z, z + t, C.wood); }
      let seed = 11 + Math.abs(Math.round((+it.x || 0) * 3 + (+it.y || 0) * 7)) % 997; const rnd = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
      for (let i = 0; i < n; i++) {
        const z0 = i * sh + t; let x = -w / 2 + t + 1;
        while (x < w / 2 - t - 4) {
          const bw = 2.5 + rnd() * 4, bh = (sh - t) * (.55 + rnd() * .35), front = h / 2 - 2 - rnd() * 3;
          if (rnd() < .1) { x += 6 + rnd() * 8; continue; }   // a gap now and then
          const x1 = Math.min(x + bw, w / 2 - t - 1); if (x1 - x < 1) break;
          const col = BOOKS[Math.floor(rnd() * BOOKS.length)];
          P(rect(x, -h / 2 + 2, x1, front), z0, z0 + bh, col);
          x = x1 + .3;
        }
      }
    },
    tv(P, w, h, it) {
      if (it.mount !== 'stand') {   // on the wall: a bracket and a slim screen, centred about 1.25 m up unless set
        const th = Math.min(w * .5625, 200), z0 = elv(it, Math.max(40, 125 - th / 2));
        P(rect(-w * .12, -h / 2, w * .12, -h / 2 + 2.5), z0 + th * .3, z0 + th * .7, C.dark);
        P.slab(rrect(-w / 2, -h / 2 + 2, w / 2, h / 2, .8, P.cs), z0, z0 + th, C.screen, .6, {rb: .6});
        return;
      }
      const ch = Math.max(8, hgt(it, 50)), tw = Math.min(w * .86, w - 6), th = tw * .5625, ty = -h / 2 + h * .3, lz = 10;   // a media console on legs, the TV on its foot
      for (const x of [-w / 2 + 5, w / 2 - 5]) for (const y of [-h / 2 + 4, h / 2 - 4]) P.tube([x, y, 0], [x, y, lz + 1], [1, 1.6], C.legs, {seg: 8});
      P.slab(rrect(-w / 2, -h / 2, w / 2, h / 2 - 1.5, 1, P.cs), lz, ch, C.woodDark, .8, {rb: .5});
      const nd = w > 120 ? 3 : 2;
      for (let i = 0; i < nd; i++) { const x0 = -w / 2 + i * w / nd + .4, x1 = -w / 2 + (i + 1) * w / nd - .4; P.slab(rect(x0, h / 2 - 1.5, x1, h / 2), lz + 2, ch - 2, C.wood, .3); }
      P.slab(rrect(-tw * .16, ty - 7, tw * .16, ty + 7, 3, P.cs), ch, ch + 1.4, C.dark, .5);
      P.slab(rect(-tw * .03, ty - 1.4, tw * .03, ty + 1.4), ch + 1.4, ch + 9, C.dark, .4);
      P.slab(rrect(-tw / 2, ty - 2, tw / 2, ty + 2, .8, P.cs), ch + 7, ch + 7 + th, C.screen, .6, {rb: .6});
    },
    whiteboard(P, w, h, it) {
      const bh = Math.max(10, hgt(it, clamp(w * .67, 50, 150)));
      if (it.mount !== 'stand') {   // on the wall, 90 cm up unless set: aluminium frame, white face, pen tray
        const e = elv(it, 90);
        P.slab(rrect(-w / 2, -h / 2, w / 2, h / 2 - 1, .8, P.cs), e, e + bh, C.steel, .8, {rb: .8});
        P(rect(-w / 2 + 2, h / 2 - 1.5, w / 2 - 2, h / 2), e + 2, e + bh - 2, C.porcelain);
        P.slab(rect(-w * .3, h / 2, w * .3, h / 2 + 6), e - 2, e + 1, C.steel, .4);
        return;
      }
      const fw = Math.min(6, w * .04), top = 75 + bh;   // a mobile board: two feet on castors, two uprights, a two-sided board
      for (const sx of [-1, 1]) {
        const x0 = sx < 0 ? -w / 2 : w / 2 - fw, x1 = x0 + fw, xc = (x0 + x1) / 2;
        P.slab(rrect(x0, -h / 2, x1, h / 2, 1.5, P.cs), 4.5, 8, C.steel, .8);
        for (const yy of [-h / 2 + 3.5, h / 2 - 3.5]) P.blob([xc, yy, 2.6], [1.6, 2.6, 2.6], C.dark, {nu: 10, nv: 6, foot: ellipse(xc, yy, 1.6, 2.6, 8)});
        P.tube([xc, 0, 8], [xc, 0, top + 5], fw * .3, C.steel, {seg: 10});
      }
      P.slab(rect(-w / 2 + fw, -1.5, w / 2 - fw, 1.5), 75, top, C.steel, .6, {rb: .6});
      P(rect(-w / 2 + fw + 1.5, 1.5, w / 2 - fw - 1.5, 2), 76.5, top - 1.5, C.porcelain);
      P(rect(-w / 2 + fw + 1.5, -2, w / 2 - fw - 1.5, -1.5), 76.5, top - 1.5, C.porcelain);
      P.slab(rect(-w * .3, 1.5, w * .3, 7), 73, 76, C.steel, .4);
    },
    workbench(P, w, h, it) {   // a thick wooden top, square legs with rails, a shelf underneath and a vise on the front corner
      const T = Math.max(12, hgt(it, 91)), lo = T > 45, [wt, wl] = woods(it, C.wood, C.woodDark);
      P.slab(rect(-w / 2, -h / 2, w / 2, h / 2), T - 6, T, wt, .8, {rb: .4});
      for (const x of [-w / 2 + 6, w / 2 - 6]) for (const y of [-h / 2 + 6, h / 2 - 6]) P(rect(x - 3.5, y - 3.5, x + 3.5, y + 3.5), 0, T - 6, wl);
      if (lo) {
        for (const x of [-w / 2 + 6, w / 2 - 6]) P(rect(x - 2, -h / 2 + 9, x + 2, h / 2 - 9), 10, 16, wl);
        P.slab(rect(-w / 2 + 9, -h / 2 + 6, w / 2 - 9, h / 2 - 6), 16, 18.5, wt, .4);
      }
      const vw = Math.min(24, w * .2), vx = -w / 2 + 6 + vw / 2, vz = T - 6;
      P.slab(rect(vx - vw / 2, h / 2 - 2, vx + vw / 2, h / 2 + 2), vz - 5, vz + 8, C.steel, .5);
      P.slab(rect(vx - vw / 2, h / 2 + 4, vx + vw / 2, h / 2 + 7), vz - 5, vz + 8, C.steel, .5);
      P.tube([vx, h / 2 + 2, vz], [vx, h / 2 + 12, vz], 1.1, C.dark, {seg: 8});
      P.tube([vx - 9, h / 2 + 12, vz], [vx + 9, h / 2 + 12, vz], .7, C.dark, {seg: 6});
    },
    filecab(P, w, h, it) {   // a drawer for about every 31 cm of height, each with a pull and a label holder
      const H = Math.max(10, hgt(it, 132)), n = clamp(Math.round((H - 6) / 31.5), 1, 10), dh = (H - 6) / n;
      P.slab(rrect(-w / 2, -h / 2, w / 2, h / 2 - 1.5, .8, P.cs), 0, H, C.steel, .8);
      for (let i = 0; i < n; i++) {
        const z0 = 4 + i * dh, z1 = z0 + dh - 1;
        P.slab(rect(-w / 2 + 1, h / 2 - 1.5, w / 2 - 1, h / 2), z0, z1, C.appliance, .3);
        pull(P, [-w * .18, h / 2, z1 - 8], [w * .18, h / 2, z1 - 8], .6);
        if (P.fine) P(rect(-w * .1, h / 2 - .2, w * .1, h / 2 + .3), z1 - 5, z1 - 2.5, C.porcelain);
      }
    },
    h2c(P0, w, h, it) {   // Bambu Lab H2C, 49 x 51 x 63 cm: dark enclosure, glass door and lid, the bed, gantry and toolhead inside, screen on the front
      const b = +it.base || 0, H = 62.6, P = zs(P0.zmap(z => z + b), hgt(it, H) / H), sh = 2.4, fy = h / 2, base = 11, lid = 57;
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) P(rect(sx * (w / 2 - 6) - 2.5, sy * (h / 2 - 6) - 2.5, sx * (w / 2 - 6) + 2.5, sy * (h / 2 - 6) + 2.5), 0, 1.2, C.ink);
      P.slab(rrect(-w / 2, -h / 2, w / 2, h / 2, 2.5, P.cs), 1.2, base, C.pBody, 1, {rb: .8});
      P(rect(-w / 2, -h / 2, -w / 2 + sh, fy - sh), base, lid, C.pBody); P(rect(w / 2 - sh, -h / 2, w / 2, fy - sh), base, lid, C.pBody);
      P(rect(-w / 2 + sh, -h / 2, w / 2 - sh, -h / 2 + sh), base, lid, C.pBody);
      P.slab(rect(-w / 2, -h / 2, w / 2, -h / 2 + 6), lid, H, C.pBody, .8); P.slab(rect(-w / 2, fy - 5, w / 2, fy), lid, H, C.pBody, .8);
      P(rect(-w / 2, -h / 2 + 6, -w / 2 + 4, fy - 5), lid, H, C.pBody); P(rect(w / 2 - 4, -h / 2 + 6, w / 2, fy - 5), lid, H, C.pBody);
      P.glass(rect(-w / 2 + 4, -h / 2 + 6, w / 2 - 4, fy - 5), H - 1.4, H - .7);
      P(rect(-w / 2, fy - sh, -w / 2 + 3.2, fy), base, lid, C.pTrim); P(rect(w / 2 - 3.2, fy - sh, w / 2, fy), base, lid, C.pTrim);
      P(rect(-w / 2 + 3.2, fy - sh, w / 2 - 3.2, fy), lid - 7, lid, C.pTrim);
      P.glass(rect(-w / 2 + 3.2, fy - 1.5, w / 2 - 3.2, fy - .7), base + .4, lid - 7);
      P(rect(w * .1, fy - .1, w * .4, fy + .3), lid - 6.2, lid - 1.2, C.pLit);
      P.slab(rect(w / 2 - 6, fy - .4, w / 2 - 4.8, fy + 1.4), base + 14, base + 30, C.pTrim, .3);
      P(rect(-w * .3, -h * .27, w * .3, h * .28), base + 6, base + 7.5, C.dark);
      P(rect(-w * .33, -h * .3, w * .33, h * .31), base + 7.5, base + 8.1, C.pPlate);
      if (P.fine) P.slab(rrect(-w * .08, -h * .02, w * .06, h * .1, 2, P.cs), base + 8.1, base + 15, C.printed, .8);
      for (const sx of [-1, 1]) P(rect(sx * (w / 2 - sh - 2) - 1, -h / 2 + sh, sx * (w / 2 - sh - 2) + 1, fy - sh - 1), lid - 4.5, lid - 2.5, C.alu);
      const gy = -h * .04, tx = w * .06;
      P(rect(-w / 2 + sh + 1, gy - 1.2, w / 2 - sh - 1, gy + 1.2), lid - 5, lid - 2.6, C.dark);
      P.slab(rrect(tx - 4.5, gy - 3.5, tx + 4.5, gy + 4.5, 1, P.cs), lid - 16, lid - 3, C.pTrim, .8);
      P.tube([tx, gy + .5, lid - 16], [tx, gy + .5, lid - 17.6], [.7, .3], C.chrome, {seg: 6});
    },
    m5(P0, w, h, it) {   // Anker M5, 50 x 44 x 47 cm: a base with the screen, the bed sliding front to back, an aluminium gantry with the toolhead
      const b = +it.base || 0, H = 47, P = zs(P0.zmap(z => z + b), hgt(it, H) / H), yc = -h * .06, ux = w / 2 - 3.5;
      P.slab(rrect(-w / 2 + 1, -h / 2 + 2, w / 2 - 1, h / 2 - 3, 2, P.cs), 0, 7, C.m5base, 1);
      P.slab(rect(w * .14, h / 2 - 9.5, w * .42, h / 2 - 8.3), 7, 13, C.screen, .3, {lean: -3});
      const bw = Math.min(13.5, w * .3), bd = Math.min(14, h * .34);
      P(rect(-bw, yc - bd + 2, bw, yc + bd + 2), 7, 8.6, C.alu);
      P(rect(-bw + 1, yc - bd + 3, bw - 1, yc + bd + 1), 8.6, 9.3, C.ink);
      for (const sx of [-1, 1]) {
        P(rect(sx * ux - 3, yc - 3.5, sx * ux + 3, yc + 3.5), 0, 6, C.m5base);
        P.slab(rect(sx * ux - 2.2, yc - 3, sx * ux + 2.2, yc + 3), 6, H - 3.5, C.alu, .4);
      }
      P.slab(rect(-w / 2 + 1.3, yc - 3, w / 2 - 1.3, yc + 3), H - 4, H, C.alu, .6);
      const zx = 27, hx = w * .05;
      P.slab(rect(-ux + 2.2, yc + 3, ux - 2.2, yc + 6.5), zx, zx + 3.5, C.ink, .3);
      P.slab(rrect(hx - 4, yc + 5, hx + 4, yc + 12, 1, P.cs), zx - 5, zx + 5.5, C.pTrim, .8);
      P.tube([hx, yc + 9, zx - 5], [hx, yc + 9, zx - 6.6], [.6, .3], C.chrome, {seg: 6});
      if (P.fine) P.slab(rrect(-4, yc - 2, 4, yc + 6, 2, P.cs), 9.3, 15, C.printed, .8);
    },
    shelves(P, w, h, it) {   // floating boards on L brackets, books, and a plant on the top shelf
      const e = elv(it, 100), H = Math.max(3, hgt(it, 80)), t = 2.5, n = clamp(Math.round(H / 38) + 1, 1, 10), gap = n > 1 ? (H - t) / (n - 1) : 0, back = -h / 2;
      let seed = 7 + Math.abs(Math.round((+it.x || 0) * 3 + (+it.y || 0) * 5)) % 991; const rnd = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
      for (let i = 0; i < n; i++) {
        const z = e + i * gap, room = i < n - 1 ? gap - t - 1.5 : 26;
        P.slab(rect(-w / 2, back, w / 2, h / 2), z, z + t, C.wood, .5, {rb: .3});
        for (const s of [-1, 1]) {
          const x = s * w * .32;
          P(rect(x - 1.2, back, x + 1.2, back + .5), Math.max(0, z - 12), z, C.dark);
          P(rect(x - 1.2, back + .5, x + 1.2, back + h * .8), z - .5, z, C.dark);
        }
        if (room < 8) continue;
        const top = i === n - 1;
        if (top && P.fine && w > 40) {
          const px = w / 2 - Math.min(10, w * .14), py = back + h * .5, r = Math.min(6, h * .25, w * .09);
          P.lathe([[r * .72, z + t], [r, z + t + r * 1.6]], C.pot, {cx: px, cy: py, seg: 14});
          P.blob([px, py, z + t + r * 1.6 + r * .8], [r * 1.35, r * 1.25, r * 1.1], C.leaf, {nu: 12, nv: 7});
        }
        let x = -w / 2 + 3; const xEnd = top && w > 40 ? w * .15 : w / 2 - 3;
        while (x < xEnd - 2) {
          const bw = 1.8 + rnd() * 2.6, bh = Math.min(room, 14 + rnd() * 10), dep = Math.min(h - 1.5, 14 + rnd() * 6);
          if (rnd() < .12) { x += 4 + rnd() * 6; continue; }
          const x1 = Math.min(x + bw, xEnd); if (x1 - x < 1) break;
          P(rect(x, back + 1, x1, back + dep), z + t, z + t + bh, BOOKS[Math.floor(rnd() * BOOKS.length)]);
          x = x1 + .25;
        }
      }
    },
    pegboard(P, w, h, it) {   // a perforated board with hooks and tools; on the wall, or on a frame standing on castors
      const stand = it.mount === 'stand', H = Math.max(10, hgt(it, stand ? 180 : 60));
      const board = (x0, x1, yb, z0, z1, faces) => {   // the board from yb (its back) .6 cm forward, holes on the given faces (+1 front, -1 back)
        P.slab(rect(x0, yb, x1, yb + .6), z0, z1, C.peg, .2);
        const pitch = P.fine ? 5 : 8, nx = Math.max(0, Math.floor((x1 - x0 - 3) / pitch)), nz = Math.max(0, Math.floor((z1 - z0 - 3) / pitch));
        const ox = (x0 + x1) / 2 - (nx - 1) * pitch / 2, oz = (z0 + z1) / 2 - (nz - 1) * pitch / 2, r = .42;
        for (const f of faces) {
          const y = f > 0 ? yb + .63 : yb - .03;
          for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
            const x = ox + i * pitch, z = oz + j * pitch, q = [[x - r, y, z - r], [x + r, y, z - r], [x + r, y, z + r], [x - r, y, z + r]];
            P.quad(q, C.hole, [0, f, 0]);
          }
        }
      };
      const tools = (yf, z0, z1) => {   // hung on the front face (at yf): a hammer, a wrench, screwdrivers in a holder, and a little shelf
        if (!P.fine || w < 50) return;
        const zc = (z0 + z1) / 2, k = Math.min(1, (z1 - z0) / 60);
        const x1 = -w * .32, x2 = -w * .1, x3 = w * .12, x4 = w * .33;
        P.tube([x1, yf, zc + 4 * k], [x1, yf + 3.5, zc + 4 * k], .3, C.chrome, {seg: 5});
        P.tube([x1, yf + 2.2, zc - 16 * k], [x1, yf + 2.2, zc + 6 * k], 1.2, C.wood, {seg: 8});
        P.slab(rect(x1 - 5, yf + 1, x1 + 5, yf + 3.4), zc + 5 * k, zc + 9 * k, C.dark, .4);
        P.slab(rrect(x2 - 1.1, yf + 1.5, x2 + 1.1, yf + 2.1, .4, 2), zc - 10 * k, zc + 7 * k, C.chrome, .2);
        P.slab(rrect(x2 - 2.4, yf + 1.5, x2 + 2.4, yf + 2.1, 1, 2), zc + 6 * k, zc + 10 * k, C.chrome, .2);
        P(rect(x3 - 8, yf, x3 + 8, yf + 3), zc + 2 * k, zc + 3 * k, C.dark);
        [-5, 0, 5].forEach((dx, i) => {
          P.tube([x3 + dx, yf + 1.5, zc + 3 * k], [x3 + dx, yf + 1.5, zc + 12 * k], 1.2, i === 1 ? C.toolYellow : C.toolRed, {seg: 8});
          P.tube([x3 + dx, yf + 1.5, zc + 3 * k], [x3 + dx, yf + 1.5, zc - 7 * k], .3, C.chrome, {seg: 5});
        });
        P(rect(x4 - 9, yf, x4 + 9, yf + 6), zc - 2 * k, zc - 1 * k, C.dark);
        [-5, 0, 5].forEach(dx => { P.lathe([[2, zc - k], [2, zc + 5 * k]], C.pLit, {cx: x4 + dx, cy: yf + 3, seg: 10}); P.lathe([[2.1, zc + 5 * k], [2.1, zc + 6 * k]], C.toolRed, {cx: x4 + dx, cy: yf + 3, seg: 10}); });
      };
      if (!stand) {   // on the wall: standoffs, the board, holes and tools
        const e = elv(it, 100), yb = -h / 2 + 2.4;
        for (const sx of [-1, 1]) for (const z of [e + 4, e + H - 4]) P(rect(sx * (w / 2 - 5) - 1.5, -h / 2, sx * (w / 2 - 5) + 1.5, yb), z - 1.5, z + 1.5, C.dark);
        board(-w / 2, w / 2, yb, e, e + H, [1]); tools(yb + .6, e, e + H);
        return;
      }
      const ux = w / 2 - 2.5, z0 = Math.min(30, H * .2), z1 = H - 6;
      for (const sx of [-1, 1]) {
        P(rect(sx * ux - 2.5, -h / 2, sx * ux + 2.5, h / 2), 5.5, 8.5, C.dark);
        for (const sy of [-1, 1]) P.blob([sx * ux, sy * (h / 2 - 3), 2.8], [1.7, 2.6, 2.8], C.ink, {nu: 10, nv: 6, foot: ellipse(sx * ux, sy * (h / 2 - 3), 1.7, 2.6, 8)});
        P(rect(sx * ux - 2, -2, sx * ux + 2, 2), 8.5, H, C.dark);
      }
      P(rect(-ux + 2, -1.5, ux - 2, 1.5), H - 3, H, C.dark);
      if (z1 - z0 > 10) { board(-ux + 2, ux - 2, -.3, z0, z1, [1, -1]); tools(.3, z0, z1); }
    },
    oval(P, w, h, it) {   // an oval top on two panel pedestals joined by a beam; office chairs round it
      const on = it.chairs !== false, T = Math.max(12, hgt(it, 74)), r = tableRect('oval', w, h, on), a = (r.x1 - r.x0) / 2, b = (r.y1 - r.y0) / 2;
      if (on) for (const c of ovalChairs(w, h)) officeChair(P.child(c.x, c.y, (c.deg + 180) % 360), c.cw, c.cd);
      if (!(a > 2 && b > 2)) return;
      const [wt, wl] = woods(it, C.wood, C.woodDark);
      P.slab(ovalPts(a, b, P.seg(64)), T - 3.5, T, wt, .9, {rb: .5});
      const px = a * .52, d = Math.max(4, b * .6), th = clamp(a * .05, 3, 7);
      for (const s of [-1, 1]) {
        P.slab(rrect(s * px - th / 2, -d, s * px + th / 2, d, Math.min(1.5, th / 3), P.cs), 2, T - 3.5, wl, .5);
        P.slab(rrect(s * px - th * 1.6, -d - 4, s * px + th * 1.6, d + 4, 2, P.cs), 0, 2, C.dark, .6);
      }
      P(rect(-px, -1.2, px, 1.2), T - 14, T - 3.5, wl);
    },
    napa(P, w, h, it) {   // OSP Napa (95 x 44 in, 29 in high): a racetrack top of 1.5 in laminate with a triple-groove edge, two panel legs across it and a modesty panel between them; office chairs round it
      const on = it.chairs !== false, T = Math.max(12, hgt(it, 73.7)), r = tableRect('napa', w, h, on), a = (r.x1 - r.x0) / 2, b = (r.y1 - r.y0) / 2, [lam, groove] = woods(it, ...(Object.prototype.hasOwnProperty.call(NAPA, it.style) ? NAPA[it.style] : NAPA.espresso));
      if (on) for (const c of ovalChairs(w, h, 'napa')) officeChair(P.child(c.x, c.y, (c.deg + 180) % 360), c.cw, c.cd);
      if (!(a > 2 && b > 2)) return;
      const tt = Math.min(3.8, T * .25), z0 = T - tt, rr = Math.min(a, b), n = Math.max(2, Math.round(P.seg(12) / 2)), top = d => rrect(-a + d, -b + d, a - d, b - d, rr - d, n, true);
      if (P.fine) {   // the edge, from the bottom up: three bands with a groove between each two (and one more groove near the top)
        const g = Math.min(.3, rr * .05), ring = (d, f) => top(d).map(p => [p.x, p.y, z0 + tt * f]), rings = [], bands = [];
        const cuts = [[.2, .28], [.44, .52], [.68, .76]];
        rings.push(ring(0, 0));
        for (const [f0, f1] of cuts) { rings.push(ring(0, f0), ring(g, f0), ring(g, f1), ring(0, f1)); bands.push(lam, groove, groove, groove); }
        rings.push(ring(0, 1)); bands.push(lam);
        P.loft(rings, lam, {bands, crease: 30, bottom: true, foot: false});
      } else P.slab(top(0), z0, T, lam, .3);
      const px = a * .5, d = Math.max(2, b * .62), th = Math.min(3.8, a * .05), mh = Math.min(40, z0 * .55);
      for (const s of [-1, 1]) P.slab(rect(s * px - th / 2, -d, s * px + th / 2, d), 0, z0, lam, .25);   // the panel legs
      if (px - th / 2 > 1) P(rect(-px + th / 2, -1, px - th / 2, 1), z0 - mh, z0, lam);   // the modesty panel between them
    },
    grandder(P, w, h, it) {   // Grandder L-shaped standing desk (63 x 55 in, 70-116 cm high): two rustic brown boards spliced at the corner on a black frame of three lifting columns, a beam under each side, feet on the floor, a keypad on the front; an office chair in the corner
      const on = it.chairs !== false, top = Math.max(15, hgt(it, 74)), {dm, rw} = ldeskArms(w, h, 'grandder'), tt = Math.min(2.5, top * .1), zt = top - tt, k = C.deskFrame;
      const xs = w / 2 - rw, wt = woods(it, C.rustic, C.rustic)[0];   // the splice: the long board across the back, the return down the right side
      if (w / 2 - xs > .5 && dm > .5) { if (xs + w / 2 > .5) P.slab(rect(-w / 2, -h / 2, xs - .1, -h / 2 + dm), zt, top, wt, .4, {rb: .3}); P.slab(rect(xs + .1, -h / 2, w / 2, h / 2), zt, top, wt, .4, {rb: .3}); }
      const fz = Math.min(3, zt * .1), bz = zt - Math.min(4, zt * .15), cw = Math.min(7, rw * .2, dm * .2), cd = cw * .8, split = fz + (bz - fz) * .45;
      const legs = [[-w / 2 + Math.min(12, w * .1), -h / 2 + dm / 2, 'y', dm], [xs + rw / 2, -h / 2 + dm / 2, 'y', dm], [xs + rw / 2, h / 2 - Math.min(12, h * .1), 'x', rw]];
      for (const [x, y, ax, len] of legs) {
        const fl = len * .85, ft = Math.min(3.5, cw * .7);
        P.slab(ax === 'y' ? rect(x - ft, y - fl / 2, x + ft, y + fl / 2) : rect(x - fl / 2, y - ft, x + fl / 2, y + ft), 0, fz, k, .6);   // the foot
        P(rect(x - cw / 2, y - cd / 2, x + cw / 2, y + cd / 2), fz, split + 2, k);   // the column's lower stage
        P(rect(x - cw * .42, y - cd * .42, x + cw * .42, y + cd * .42), split, bz, k);   // the upper stage, which rises with the top
      }
      const b = Math.min(4, cw * .6);
      if (bz < zt) {
        P(rect(legs[0][0], -h / 2 + dm / 2 - b / 2, legs[1][0], -h / 2 + dm / 2 + b / 2), bz, zt, k);   // the beams under the boards
        P(rect(xs + rw / 2 - b / 2, -h / 2 + dm / 2, xs + rw / 2 + b / 2, legs[2][1]), bz, zt, k);
      }
      if (P.fine && -h / 2 + dm - 3 > -h / 2) P(rect(-w / 2 + Math.min(25, w * .15), -h / 2 + dm - 2.5, -w / 2 + Math.min(25, w * .15) + 12, -h / 2 + dm + .5), zt - 2.2, zt, k);   // the keypad
      if (on) { const c = ldeskChair(w, h, 'grandder'); officeChair(P.child(c.x, c.y, 225), c.cw, c.cd); }
    },
    ldesk(P, w, h, it) {   // a corner desk: a long top across the back, a return down the right side, steel legs, a monitor in the corner and a chair facing it
      const on = it.chairs !== false, top = Math.max(15, hgt(it, 76)), {dm, rw} = ldeskArms(w, h), zt = top - 2.5;
      const L = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [w / 2 - rw, h / 2], [w / 2 - rw, -h / 2 + dm], [-w / 2, -h / 2 + dm]].map(([x, y]) => ({x, y}));
      P.slab(L, zt, top, woods(it, C.wood, C.wood)[0], .6, {rb: .4});
      for (const [x, y] of [[-w / 2 + 4, -h / 2 + 4], [-w / 2 + 4, -h / 2 + dm - 4], [w / 2 - 4, -h / 2 + 4], [w / 2 - 4, h / 2 - 4], [w / 2 - rw + 4, h / 2 - 4]]) P.slab(rect(x - 2.2, y - 2.2, x + 2.2, y + 2.2), 0, zt, C.dark, .3);
      if (zt > 40) { P(rect(-w / 2 + 6.5, -h / 2 + 3, w / 2 - 6.5, -h / 2 + 4.5), zt - 34, zt, C.dark); P(rect(w / 2 - 4.5, -h / 2 + 6.5, w / 2 - 3, h / 2 - 6.5), zt - 34, zt, C.dark); }   // modesty panels
      const M = P.child(w / 2 - rw * .5, -h / 2 + dm * .5, 45), mw = clamp(Math.min(rw, dm) * .95, 30, 62), mh = mw * .5625;
      M.slab(rrect(-10, -7, 10, 7, 3, P.cs), top, top + 1.2, C.dark, .5);
      M.slab(rect(-2.4, -1.2, 2.4, 1.2), top + 1.2, top + 24, C.dark, .4);
      M.slab(rrect(-mw / 2, 1.2, mw / 2, 3.4, .8, P.cs), top + 12, top + 12 + mh, C.screen, .6, {rb: .6, lean: -1});
      if (Math.min(rw, dm) > 50) M.slab(rrect(-21, 16, 21, 30, 1.2, P.cs), top, top + 1.6, C.keys, .5, {rb: .3});
      if (on) { const k = ldeskChair(w, h); officeChair(P.child(k.x, k.y, 225), k.cw, k.cd); }
    },
    console(P, w, h, it) {   // a slim top on four slender legs, aprons front and back, and a shelf low down
      const T = Math.max(20, hgt(it, 80)), t = Math.min(3, T * .1), [wt] = woods(it, C.woodDark, C.woodDark);
      P.slab(rect(-w / 2, -h / 2, w / 2, h / 2), T - t, T, wt, .6, {rb: .4});
      for (const x of [-w / 2 + 2.5, w / 2 - 2.5]) for (const y of [-h / 2 + 2.5, h / 2 - 2.5]) sqLeg(P, x, y, 2, 3, T - t, C.ink);
      for (const y of [h / 2 - 3.2, -h / 2 + 1.8]) P(rect(-w / 2 + 4, y, w / 2 - 4, y + 1.4), Math.max(1, T - t - 8), T - t, C.ink);
      if (T > 45) P.slab(rect(-w / 2 + 3.5, -h / 2 + 3.5, w / 2 - 3.5, h / 2 - 3.5), 14, 16, wt, .4);
    },
    decor(P0, w, h, it) {   // a few quiet pieces on whatever is under them: two vases and a branch, books and a ball, or a bowl of three
      const b = +it.base || 0, st = it.style === 'books' || it.style === 'bowl' ? it.style : 'vases', N = {vases: 45, books: 20, bowl: 12}[st];
      const P = zs(P0.zmap(z => z + b), hgt(it, N) / N), m = Math.min(w, h);
      if (st === 'vases') {
        const r1 = Math.min(h * .4, w * .2), x1 = -w * .2, Hv = 28, r2 = Math.min(h * .3, w * .14), x2 = w * .24, y2 = h * .05;
        P.lathe([[r1 * .62, 0], [r1 * .9, Hv * .18], [r1, Hv * .42], [r1 * .78, Hv * .7], [r1 * .4, Hv * .88], [r1 * .36, Hv * .97], [r1 * .42, Hv]], C.ceramic, {seg: 20, cx: x1});
        P.lathe([[r2 * .7, 0], [r2, 5], [r2 * 1.02, 9], [r2 * .7, 13.5], [r2 * .5, 15]], C.vase2, {seg: 18, cx: x2, cy: y2});
        P.path([[x1, 0, Hv - 6], [x1 + 1, -.5, Hv + 4], [x1 + 3.5, -1.5, 36], [x1 + 4.5, -2, 45]], .3, C.twig, {seg: 5});
        P.path([[x1 + 1.5, -.7, Hv + 7], [x1 - 3.5, .5, 37], [x1 - 6, 1.5, 41]], .22, C.twig, {seg: 4});
        P.path([[x1 + 2.8, -1.2, 33], [x1 + 8, -2, 38]], .2, C.twig, {seg: 4});
        if (P.fine) for (const [x, y, z] of [[x1 + 4.5, -2, 45], [x1 - 6, 1.5, 41], [x1 + 8, -2, 38], [x1 + 2.2, -1, 40], [x1 - 2.4, .4, 35.5]]) P.blob([x, y, z], [1.3, .7, .9], C.leaf, {nu: 8, nv: 4});
      } else if (st === 'books') {
        const bw = w * .6, bd = h * .8, x0 = -w * .16;
        [[0, 3.4, 1, 4, 0], [3.4, 2.8, .92, 7, 4], [6.2, 2.4, .86, 2, -3]].forEach(([z0, th, k, c, ang]) => P.child(x0, 0, ang).slab(rect(-bw / 2 * k, -bd / 2 * k, bw / 2 * k, bd / 2 * k), z0, z0 + th, BOOKS[c], .3));
        const rb = Math.min(h * .22, w * .1, 5); P.blob([x0, 0, 8.6 + rb], [rb, rb, rb], C.decorBall, {nu: 16, nv: 8});
        const rv = Math.min(h * .2, w * .1); P.lathe([[rv * .8, 0], [rv, 3], [rv * .95, 12], [rv * .55, 17], [rv * .5, 20]], C.ceramic, {seg: 16, cx: w * .3});
      } else {
        const a = w * .44, bb = h * .44, k = m / 22;
        P.lathe([[.62, 0], [.7, .3], [.9, 3], [1, 5.5], [.97, 6]].map(([q, z]) => [q * a, z]), C.ceramic, {seg: 28, ry: bb / a});
        P.disc(0, 0, a * .72, 1.2, C.vase2, bb * .72);
        [[-w * .12, -h * .06, 5.4], [w * .11, -h * .08, 4.6], [0, h * .13, 4]].forEach(([x, y, r]) => { r *= k; P.blob([x, y, 1.2 + r], [r, r, r], C.decorBall, {nu: 14, nv: 7}); });
      }
    },
    minifridge(P, w, h, it) {   // a compact fridge in black: the door with a long grip on the right, a vent grille at the foot, four small feet
      const H = Math.max(20, hgt(it, 85)), fy = h / 2, b0 = 1.6;
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) P(ellipse(sx * (w / 2 - 4), sy * (h / 2 - 5), 1.6, 1.6, 8), 0, b0, C.ink);
      P.slab(rrect(-w / 2, -h / 2, w / 2, fy - 3.4, 1, P.cs), b0, H, C.mini, .8, {rb: .6});
      P.slab(rrect(-w / 2 + .2, fy - 3.4, w / 2 - .2, fy, 1, P.cs), b0 + 5, H - .3, C.mini, .8, {rb: .5});
      P.slab(rrect(w / 2 - 4.2, fy, w / 2 - 2.4, fy + 1.8, .6, P.cs), H * .5, H - 6, C.handle, .5);
      if (P.fine) for (let i = 0; i < 3; i++) P(rect(-w / 2 + 4, fy - 3.4, w / 2 - 4, fy - 3.1), b0 + 1 + i * 1.2, b0 + 1.6 + i * 1.2, C.ink);
    },
    cooler(P0, w, h, it) {   // a water cooler: a white cabinet, hot and cold taps over a drip tray, a blue bottle upside down on top
      const H = Math.max(40, hgt(it, 140)), P = zs(P0, H / 140), fy = h / 2, rb = Math.min(w, h) * .43;
      P.slab(rrect(-w / 2, -h / 2, w / 2, fy, 2.5, P.cs), 0, 96, C.appliance, 1, {rb: .8});
      P.slab(rrect(-w / 2 + 1.5, -h / 2 + 1.5, w / 2 - 1.5, fy - 1.5, 2, P.cs), 96, 99, C.steel, .6);
      P(rect(-w * .34, fy - .3, w * .34, fy + .2), 64, 88, C.pTrim);
      for (const [x, col] of [[-w * .18, C.hot], [w * .18, C.cold]]) { P.slab(rrect(x - 2.2, fy, x + 2.2, fy + 3.4, .8, P.cs), 78, 83, col, .6); P.tube([x, fy + 2, 78], [x, fy + 2, 75.5], .5, C.chrome, {seg: 6}); }
      P.slab(rect(-w * .32, fy - 1, w * .32, fy + 5), 64, 66.5, C.dark, .5);
      P.lathe([[2.6, 98], [2.6, 101.5], [rb * .5, 104], [rb * .92, 108], [rb, 111], [rb, 118], [rb * .97, 120], [rb, 122], [rb, 133], [rb * .9, 137.5], [rb * .6, 139.6], [rb * .3, 140]], C.bottle, {seg: 24});
    },
    toolchest(P, w, h, it) {   // a rolling cabinet of drawers on castors with a chest on top: red steel, long aluminium pulls, a side handle, a domed lid
      const H = Math.max(30, hgt(it, 137)), fy = h / 2, cz = Math.min(12, H * .09), split = cz + (H - cz) * .6, lid = Math.min(6, (H - split) * .2);
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
        const x = sx * (w / 2 - 6), y = sy * (h / 2 - 6), r = cz * .42;
        P.tube([x - 1.6, y, r], [x + 1.6, y, r], r, C.ink, {seg: 12});
        P(rect(x - 2.6, y - 2.6, x + 2.6, y + 2.6), cz * .82, cz, C.steel);
      }
      const drawers = (z0, z1, n) => {
        const g = .35, dh = (z1 - z0) / n;
        for (let i = 0; i < n; i++) {
          const a = z0 + i * dh + g, c = a + dh - 2 * g; if (c - a < 1) continue;
          P.slab(rect(-w / 2 + 1.5, fy - 1, w / 2 - 1.5, fy), a, c, C.chestRed, .25);
          P.slab(rect(-w / 2 + 3, fy, w / 2 - 3, fy + 1.3), Math.max(a, c - 2.2), c - .8, C.alu, .3);
        }
      };
      P.slab(rect(-w / 2, -h / 2, w / 2, fy - 1), cz, split - .4, C.chestRed, .6);
      drawers(cz + 2, split - 2, clamp(Math.round((split - cz) / 13), 1, 12));
      P.slab(rect(-w / 2 - .2, -h / 2 - .2, w / 2 + .2, fy + .2), split - .4, split, C.ink, .2);
      P.slab(rect(-w / 2, -h / 2, w / 2, fy - 1), split, H - lid, C.chestRed, .6);
      drawers(split + 1.5, H - lid - 1.5, clamp(Math.round((H - lid - split) / 11), 1, 10));
      P.slab(rect(-w / 2 - .4, -h / 2 - .4, w / 2 + .4, fy + .4), H - lid, H, C.chestRed, .6, {rb: .8, dome: .25});
      const hx = w / 2 + 3, hz = split - 10;
      P.tube([hx, -h * .3, hz], [hx, h * .3, hz], .9, C.chrome, {seg: 8});
      for (const y of [-h * .3, h * .3]) P.tube([w / 2, y, hz], [hx, y, hz], .7, C.chrome, {seg: 6});
    },
    shopcab(P, w, h, it) {   // a tall steel cabinet: two doors with louvres top and bottom, a locking handle where they meet
      const H = Math.max(30, hgt(it, 183)), fy = h / 2, g = .35;
      P.slab(rect(-w / 2, -h / 2, w / 2, fy - 1.2), 0, H, C.cabGrey, .5);
      for (const s of [-1, 1]) {
        const x0 = s < 0 ? -w / 2 + .6 : g, x1 = s < 0 ? -g : w / 2 - .6, xc = (x0 + x1) / 2, vw = (x1 - x0) * .6;
        P.slab(rect(x0, fy - 1.2, x1, fy), 4, H - 2, C.cabDoor, .25);
        if (P.fine && H > 60) for (const zb of [H - 22, 10]) for (let i = 0; i < 5; i++) P(rect(xc - vw / 2, fy - .1, xc + vw / 2, fy + .25), zb + i * 2, zb + i * 2 + .7, C.ink);
      }
      P.slab(rrect(1, fy, 4, fy + 2.2, .7, P.cs), H * .44, H * .44 + 16, C.chrome, .4);
      P.tube([-2.5, fy, H * .44 + 8], [-2.5, fy + 1, H * .44 + 8], 1.1, C.chrome, {seg: 10});
    },
    drillpress(P0, w, h, it) {   // floor-standing (on a bench: benchtop): base, column, table on its arm, the head with motor and belt cover, quill and chuck, three feed handles
      const b = +it.base || 0, P = P0.zmap(z => z + b), H = Math.max(30, hgt(it, b > 0 ? 90 : 165));
      const cy = -h / 2 + 15, sy = -h / 2 + h * .64, cr = clamp(w * .09, 2.5, 4.5), hz1 = H - 7, hz0 = H - 33, tr = Math.min(w * .36, h * .24), tz = clamp(H * (b > 0 ? .3 : .52), 12, Math.max(12, hz0 - 18));
      P.slab(rrect(-w * .36, -h / 2 + 1, w * .36, -h / 2 + 1 + h * .82, 3, P.cs), 0, 5, C.machine, .8, {rb: .6});
      P.tube([0, cy, 5], [0, cy, hz0 + 2], cr, C.chrome, {seg: 16});
      P.tube([0, cy, 5], [0, cy, 9], cr * 1.8, C.machine, {seg: 16});
      P.tube([0, cy, tz - 9], [0, cy, tz - 1], cr * 1.55, C.machine, {seg: 14});
      P.slab(rect(-3, cy, 3, sy), tz - 8, tz - 2, C.machine, .6);
      P.slab(ellipse(0, sy, tr, tr, P.seg(28)), tz - 3, tz, C.machine, .8, {rb: .4});
      P.slab(rrect(-w * .22, -h / 2 + 3, w * .22, sy + 7, 4, P.cs), hz0, hz1, C.machine, 1.5, {rb: 1});
      P.slab(rrect(-w * .2, -h / 2 + 2, w * .2, sy + 6, 6, P.cs), hz1, H, C.machineLight, 1.5, {rb: 1.5, dome: .5});
      P.tube([0, -h / 2 + 6, hz0 - 14], [0, -h / 2 + 6, hz0 + 4], 5.5, C.machineDark, {seg: 18});
      P.tube([0, sy, hz0], [0, sy, hz0 - 8], 2.6, C.chrome, {seg: 12});
      P.tube([0, sy, hz0 - 8], [0, sy, hz0 - 14], [2.4, 1.5], C.dark, {seg: 12});
      P.tube([0, sy, hz0 - 14], [0, sy, hz0 - 24], .45, C.steel, {seg: 6});
      const hub = [w * .22 + 1.5, sy - 8, hz0 + 10];
      P.tube([w * .22, hub[1], hub[2]], hub, 2.2, C.machineDark, {seg: 12});
      for (let i = 0; i < 3; i++) { const a = i / 3 * Math.PI * 2 + .4, e = [hub[0], hub[1] + Math.cos(a) * 17, hub[2] + Math.sin(a) * 17]; P.tube(hub, e, .6, C.chrome, {seg: 6}); P.blob(e, [1.6, 1.6, 1.6], C.ink, {nu: 10, nv: 5}); }
      P.slab(rect(-4, sy + 7, 4, sy + 8.5), hz1 - 10, hz1 - 3, C.dark, .3);
    },
    vise(P0, w, h, it) {   // a bench vise: swivel base, the body with an anvil, two jaws with steel plates, the slide, the screw and a T-handle
      const b = +it.base || 0, P = zs(P0.zmap(z => z + b), hgt(it, 20) / 20), rb = Math.min(w * .48, h * .32);
      P.lathe([[rb, 0], [rb, 2], [rb * .84, 3.2]], C.castIron, {seg: 20, cy: -h * .14});
      P.slab(rrect(-w * .3, -h / 2 + 1, w * .3, h * .02, 1.5, P.cs), 3, 14, C.castIron, 1.2, {rb: .8});
      P.slab(rrect(-w * .26, -h / 2, w * .26, -h / 2 + h * .2, 1, P.cs), 14, 16.5, C.castIron, .8, {rb: .5});
      P.slab(rect(-w / 2 + 1, -h * .08, w / 2 - 1, h * .02), 9, 20, C.castIron, .8);
      P.slab(rect(-w / 2 + 1.3, h * .02, w / 2 - 1.3, h * .045), 13, 19.6, C.steel, .2);
      P.slab(rect(-w / 2 + 1, h * .1, w / 2 - 1, h * .2), 9, 20, C.castIron, .8);
      P.slab(rect(-w / 2 + 1.3, h * .075, w / 2 - 1.3, h * .1), 13, 19.6, C.steel, .2);
      P.slab(rrect(-w * .2, h * .02, w * .2, h * .34, 1, P.cs), 5, 12, C.castIron, .8);
      P.tube([0, h * .34, 8.5], [0, h * .38, 8.5], 2, C.castIron, {seg: 12});
      P.tube([0, h * .38, 8.5], [0, h * .41, 8.5], 1, C.steel, {seg: 10});
      P.tube([-w * .45, h * .41, 8.5], [w * .45, h * .41, 8.5], .55, C.steel, {seg: 8});
      for (const s of [-1, 1]) P.blob([s * w * .45, h * .41, 8.5], [1, 1, 1], C.steel, {nu: 8, nv: 4});
    },
    floorlamp(P, w, h, it) {   // an arc floor lamp (Plalum, 151 cm): matte black, a weighted round base, a pole, a neck arching forward, a bell shade aimed down
      const s = lampShape(w, h, Math.max(40, hgt(it, 151))), bl = C.lampBlack;
      P.lathe([[s.rb, 0], [s.rb, 1.4], [s.rb - .5, 2.2], [3, 2.6], [2, 3.4], [1.3, 3.9]], bl, {seg: 32, cy: s.by});
      P.tube([0, s.by, 3.5], [0, s.by, s.zc], .85, bl, {seg: 12});
      P.tube([0, s.by, s.zc - 1.2], [0, s.by, s.zc + .6], 1.15, bl, {seg: 12});   // where the pole and the neck screw together
      P.path(s.neck, .75, bl, {seg: 10});
      const [u, v] = axisFrame(s.ax), n = P.seg(24), e = s.end, ring = (d, r) => circle3([e[0] + s.ax[0] * d, e[1] + s.ax[1] * d, e[2] + s.ax[2] * d], u, v, r, r, n);
      P.blob(e, [1.3, 1.3, 1.3], bl, {nu: 10, nv: 6});   // the joint the shade turns on
      P.loft([ring(-.6, 2.3), ring(1.5, 2.9), ring(5, 4.2), ring(10, 5.7), ring(13, 6.3)], bl, {top: false, bottom: true, foot: false});
      P.loft([ring(1.6, 2.55), ring(5, 3.95), ring(10, 5.45), ring(12.9, 6.05)], C.shadeIn, {inside: true, top: false, bottom: false, foot: false});
      P.loft([ring(3, 3.2), ring(4.4, 3.55)], C.bulb, {top: true, bottom: false, foot: false});   // the bulb's face
    },
    graphic() {},   // a wall graphic: built by wallGraphic, with the wall panels
    ladder(P, w, h, it) {   // a leaning ladder bookcase (Zipcode Design Loucks, 70 in): two rails leaning from the floor at the front to the wall at the top, five trays with raised edges, deepest at the bottom, and a third leg under the bottom one
      const H = Math.max(60, hgt(it, 177.8)), k = H / 177.8, bk = C.ladderBlack, back = -h / 2 + .2, rw = Math.min(6.7, h * .3), rt = 1.75;
      for (const s of [-1, 1]) {   // the rails: 6.7 cm deep, 1.75 cm thick, their front edge from the front at the floor to 6.7 cm off the wall at the top
        const x0 = s * (w / 2 - rt), x1 = s * w / 2, ring = (y0, z) => [[Math.min(x0, x1), y0, z], [Math.max(x0, x1), y0, z], [Math.max(x0, x1), y0 - rw, z], [Math.min(x0, x1), y0 - rw, z]];
        P.loft([ring(h / 2, 0), ring(-h / 2 + rw, H)], bk, {top: true, bottom: true});
      }
      const tw = Math.max(5, w / 2 - rt - .3);   // trays sit between the rails
      for (let i = 0; i < 5; i++) {   // 33 cm apart; 14, 12, 10, 8 and 6 in deep from the bottom (in step with the footprint)
        const z = (10 + i * 33) * k, d = Math.max(6, h * (1 - i / 7)) - .2, f = back + d;
        P.slab(rect(-tw, back, tw, f), z, z + 1.6, bk, .3);   // the shelf
        P.slab(rect(-tw, back, tw, back + 1.2), z + 1.6, z + 5.1, bk, .25);   // its raised back
        for (const s of [-1, 1]) P.slab(rect(s < 0 ? -tw : tw - 1.2, back + 1.2, s < 0 ? -tw + 1.2 : tw, f), z + 1.6, z + 3.4, bk, .25);   // and sides
        if (i === 0) P.slab(rect(-3.35, back, 3.35, back + 1.75), 0, z, bk, .2);   // the third leg
      }
    },
    nespresso(P0, w, h, it) {   // Nespresso Vertuo Pop+ Deluxe, 22 x 37 x 27 cm, matte black and gold: the water tank at the back, a round head with a gold lid over the cup, a round drip tray
      const b = +it.base || 0, P = zs(P0.zmap(z => z + b), hgt(it, 26.5) / 26.5), r = w / 2, fy = h / 2, by = -h / 2, hc = fy - r, k = C.nesBlack;
      P.slab(rrect(-r + 1.2, by, r - 1.2, by + 10, 2.6, P.cs), 0, 20.5, C.nesTank, 1.2, {rb: .6});   // the tank, smoked
      P.slab(rrect(-r + 1.5, by + .3, r - 1.5, by + 9.7, 2.3, P.cs), 20.5, 21.6, k, .5);
      P.slab(rrect(-r, by + 8.5, r, Math.max(by + 12, hc - r * .35), 2.4, P.cs), 0, 24.5, k, 1.2, {rb: .8});   // the body behind the cup
      const head = [], nn = P.seg(20);
      for (let i = 0; i <= nn; i++) { const a = i / nn * Math.PI; head.push({x: r * Math.cos(a), y: hc + r * Math.sin(a)}); }
      head.push({x: -r, y: by + 8.5}, {x: r, y: by + 8.5});
      P.slab(head, 13.5, 25.4, k, 1.6, {rb: 1.4});   // the head over the cup, round at the front
      P.lathe([[r - .9, 24.9], [r - .9, 25.9], [r - 1.8, 26.4], [r - 3.4, 26.5], [r - 3.6, 26.5]], C.nesGold, {seg: 32, cy: hc - .6});   // the gold lid
      P.lathe([[r - 3.6, 26.35], [r - 3.6, 26.45], [.4, 26.45]], k, {seg: 28, cy: hc - .6});
      P.lathe([[1.8, 26.4], [1.8, 26.9], [1.4, 27.1], [.2, 27.1]], C.nesGold, {seg: 14, cy: hc + r * .62});   // the button
      P.tube([0, hc, 13.6], [0, hc, 12.3], 1.7, k, {seg: 16});   // the spout
      P.lathe([[r - 2.2, 0], [r - 2.2, 1.7], [r - 2.8, 2.1], [.5, 2.1]], k, {seg: 28, cy: hc + .4});   // the drip tray
      P.lathe([[r - 3.3, 2.05], [r - 3.3, 2.35], [.3, 2.35]], C.pTrim, {seg: 28, cy: hc + .4});   // the cup rest
    },
    mastercraft(P, w, h, it) {   // Mastercraft 5-shelf rack (48 x 24 x 72 in): black steel angle posts with keyhole slots, black beams at five levels (front, back and ends), grey laminated boards
      const H = Math.max(20, hgt(it, 183)), k = C.rackBlack, a = Math.min(3.8, w * .15, h * .15), t = Math.min(.3, a * .2), bd = Math.min(2.2, h * .18), ed = Math.min(1.6, w * .13), bh = Math.min(4, H * .03), z0 = Math.min(8, H * .044);
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) {   // the posts: angles, their corner outward
        const xo = sx * w / 2, yo = sy * h / 2, xi = sx * (w / 2 - a), yi = sy * (h / 2 - a), xt = sx * (w / 2 - t), yt = sy * (h / 2 - t);
        P(rect(Math.min(xo, xi), Math.min(yo, yt), Math.max(xo, xi), Math.max(yo, yt)), 0, H, k);   // the face to the front (or back)
        P(rect(Math.min(xo, xt), Math.min(yt, yi), Math.max(xo, xt), Math.max(yt, yi)), 0, H, k);   // the face to the end
        if (P.fine && a > 1.5) for (let z = 5; z < H - 3; z += 3.8) {   // keyhole slots up both faces
          const xm = sx * (w / 2 - a * .55), ym = sy * (h / 2 - a * .55), q = .3, z1 = z + 1.5;
          P.quad([[xm - q, yo + sy * .02, z], [xm + q, yo + sy * .02, z], [xm + q, yo + sy * .02, z1], [xm - q, yo + sy * .02, z1]], C.slot, [0, sy, 0]);
          P.quad([[xm - q, yt - sy * .02, z], [xm + q, yt - sy * .02, z], [xm + q, yt - sy * .02, z1], [xm - q, yt - sy * .02, z1]], C.slot, [0, -sy, 0]);
          P.quad([[xo + sx * .02, ym - q, z], [xo + sx * .02, ym + q, z], [xo + sx * .02, ym + q, z1], [xo + sx * .02, ym - q, z1]], C.slot, [sx, 0, 0]);
        }
      }
      for (let i = 0; i < 5; i++) {   // the levels: the bottom one a little off the floor, the top one at the top of the posts, the rest evenly between
        const z = z0 + (H - z0) * i / 4, zb = Math.max(.1, z - bh);
        P(rect(-w / 2 + t, h / 2 - bd, w / 2 - t, h / 2), zb, z, k); P(rect(-w / 2 + t, -h / 2, w / 2 - t, -h / 2 + bd), zb, z, k);   // beams front and back
        for (const sx of [-1, 1]) P(rect(sx > 0 ? w / 2 - ed : -w / 2, -h / 2 + bd, sx > 0 ? w / 2 : -w / 2 + ed, h / 2 - bd), Math.max(.1, z - bh * .75), z, k);   // and at the ends
        P.slab(rect(-w / 2 + ed, -h / 2 + bd, w / 2 - ed, h / 2 - bd), Math.max(.05, z - 1.6), z - .05, C.rackBoard, .12);   // the board, in the beams
      }
    },
    vevorbench(P, w, h, it) {   // VEVOR adjustable workbench (61 x 20 in, 27.1-36 in high): a butcher-block top, a black steel apron, four legs whose lower tubes telescope (pin holes), rails at the ends, levelling feet, a power strip on the front
      const T = Math.max(14, hgt(it, 91.4)), k = C.benchBlack, tt = Math.min(3, T * .15), za = T - tt, ah = Math.min(4.5, za * .2), ox = Math.min(2.5, w * .06), oy = Math.min(1.5, h * .06);
      const x0 = -w / 2 + ox, x1 = w / 2 - ox, y0 = -h / 2 + oy, y1 = h / 2 - oy, ls = Math.min(5, (x1 - x0) * .2, (y1 - y0) * .3), li = ls * .84, at = Math.min(.8, ls * .25), zf = Math.min(3, (za - ah) * .1);
      const [bt, bs] = woods(it, C.butcher, C.butcherSeam);
      P.slab(rect(-w / 2, -h / 2, w / 2, h / 2), za, T, bt, .35, {rb: .2});   // the top
      if (P.fine && bs !== bt) for (let y = -h / 2 + 4.6; y < h / 2 - 2; y += 4.6) P.quad([[-w / 2 + .4, y - .06, T + .02], [w / 2 - .4, y - .06, T + .02], [w / 2 - .4, y + .06, T + .02], [-w / 2 + .4, y + .06, T + .02]], bs, [0, 0, 1]);   // the seams between its strips
      const zA = za - ah;   // the apron: steel angle round the underside, front, back and ends
      P(rect(x0, y1 - at, x1, y1), zA, za, k); P(rect(x0, y0, x1, y0 + at), zA, za, k);
      P(rect(x0, y0 + at, x0 + at, y1 - at), zA, za, k); P(rect(x1 - at, y0 + at, x1, y1 - at), zA, za, k);
      const zo = Math.max(zf + 2, zA - Math.min(38, (zA - zf) * .75)), rz = Math.min(zA - .5, zo + Math.min(9, (zA - zo) * .3));   // where the outer tube ends, and the end rails
      for (const sx of [-1, 1]) {
        const cx = sx * (w / 2 - ox - ls / 2);
        for (const sy of [-1, 1]) {
          const cy = sy * (h / 2 - oy - ls / 2);
          P(rect(cx - ls / 2, cy - ls / 2, cx + ls / 2, cy + ls / 2), zo, zA, k);   // the outer tube, fixed to the apron
          P(rect(cx - li / 2, cy - li / 2, cx + li / 2, cy + li / 2), zf, zo + .5, k);   // the inner one, set at its height with a pin
          if (P.fine && li > 2) for (let z = zf + 2; z < zo - 1; z += 3.2) {
            const q = Math.min(.4, li * .12), fy = cy + sy * (li / 2 + .02), fx = cx + sx * (li / 2 + .02);
            P.quad([[cx - q, fy, z], [cx + q, fy, z], [cx + q, fy, z + 2 * q], [cx - q, fy, z + 2 * q]], C.slot, [0, sy, 0]);
            P.quad([[fx, cy - q, z], [fx, cy + q, z], [fx, cy + q, z + 2 * q], [fx, cy - q, z + 2 * q]], C.slot, [sx, 0, 0]);
          }
          P.lathe([[ls * .55, 0], [ls * .55, zf * .4], [ls * .42, zf * .55], [.6, zf * .55]], C.ink, {cx, cy, seg: 14});   // the levelling foot
          P.tube([cx, cy, zf * .5], [cx, cy, zf + .3], Math.min(.6, li * .2), C.steel, {seg: 8});
        }
        if (rz - 3 > zo - 1) P(rect(cx - ls * .3, -h / 2 + oy + ls, cx + ls * .3, h / 2 - oy - ls), rz - 3, rz, k);   // the rail between the front and back legs
      }
      const sl = Math.min(32, (x1 - x0) * .3), s1 = x1 - Math.min(8, w * .06), s0 = s1 - sl, sd = Math.min(3.5, h * .07), sz0 = zA + .3, sz1 = za - .4;   // the power strip, on the front of the apron by the right end
      if (sz1 - sz0 > .6 && sl > 3) {
        P.slab(rect(s0, y1, s1, y1 + sd), sz0, sz1, k, .4);
        if (P.fine) {
          const fy = y1 + sd + .03, zm = (sz0 + sz1) / 2, q = Math.min(1.2, (sz1 - sz0) * .3);
          for (let i = 0; i < 4; i++) { const x = s0 + sl * (.14 + i * .17); P.quad([[x - q, fy, zm - q], [x + q, fy, zm - q], [x + q, fy, zm + q], [x - q, fy, zm + q]], C.outlet, [0, 1, 0]); }
          const xs = s0 + sl * .9; P.quad([[xs - q * .6, fy, zm - q], [xs + q * .6, fy, zm - q], [xs + q * .6, fy, zm + q], [xs - q * .6, fy, zm + q]], C.switchRed, [0, 1, 0]);
        }
      }
    },
    alex(P, w, h, it) {   // IKEA ALEX drawer unit with drop-file storage (36 x 58 x 70 cm), white: three shallow drawers over a deep one for hanging files, each front with a scooped grip in its top edge
      const H = Math.max(8, hgt(it, 70)), wh = C.alexWhite, t = Math.min(1.8, w * .08, h * .08), fy = h / 2, ft = Math.min(1.8, h * .06), g = .3, zt = H - t;
      for (const s of [-1, 1]) P.slab(rect(s < 0 ? -w / 2 : w / 2 - t, -h / 2, s < 0 ? -w / 2 + t : w / 2, fy), 0, H, wh, .15);   // the sides, down to the floor
      P.slab(rect(-w / 2 + t, -h / 2, w / 2 - t, fy), zt, H, wh, .15);   // the top
      P(rect(-w / 2 + t, -h / 2, w / 2 - t, fy - ft), 0, zt, C.alexIn);   // the drawers behind the fronts: it shows in the grips and the gaps
      const x0 = -w / 2 + t + g, x1 = w / 2 - t - g, zb = Math.min(.4, H * .01), hf = zt - g - zb, fh = hf * .575, sh = (hf - fh - 3 * g) / 3;
      if (!(x1 - x0 > .5 && sh > .3)) return;
      const front = (z0, z1) => {   // a front, the grip cut out of its top edge in the middle
        const gw = Math.min(10, (x1 - x0) * .4) / 2, gd = Math.min(2.2, (z1 - z0) * .3), pts = [[x0, z0], [x1, z0], [x1, z1], [gw, z1]], m = Math.max(4, P.seg(10));
        for (let i = 1; i < m; i++) { const a = i / m * Math.PI; pts.push([Math.cos(a) * gw, z1 - Math.sin(a) * gd]); }
        pts.push([-gw, z1], [x0, z1]);
        P.loft([pts.map(([x, z]) => [x, fy - ft, z]), pts.map(([x, z]) => [x, fy, z])], wh, {bottom: true, foot: false, crease: 40});
      };
      front(zb, zb + fh);
      for (let i = 0; i < 3; i++) { const z = zb + fh + g + i * (sh + g); front(z, z + sh); }
    },
    markfrost(P0, w, h, it) {   // IKEA MARKFROST with a MOLNART bulb, 26 cm: a black marble cylinder 8.7 cm across and 11 high, a black socket, and an ellipse bulb 15 cm across of iridescent glass with an orange spiral filament
      const b = +it.base || 0, P = zs(P0.zmap(z => z + b), hgt(it, 26) / 26), R = Math.max(.5, Math.min(w, h) / 2), k = R / 7.5;
      P.lathe([[4.35 * k, 0], [4.35 * k, 10.7], [4.1 * k, 11], [2.4 * k, 11]], C.marble, {seg: 32});   // the marble
      P.lathe([[2.25 * k, 10.95], [2.25 * k, 12.2], [2 * k, 12.6], [1.2 * k, 12.6]], C.lampBlack, {seg: 20});   // the socket
      const zc = 20.3, rz = 5.9, prof = [[1.2 * k, 12.5], [1.35 * k, 13.4], [1.8 * k, 14.1]], m = 14, t0 = Math.asin(clamp(-(zc - 14.6) / rz, -1, 1));   // the bulb: a neck, then a globe flatter than a ball
      for (let i = 0; i <= m; i++) { const t = t0 + (Math.PI / 2 - t0) * i / m; prof.push([t < 0 ? Math.max(1.8 * k, R * Math.cos(t)) : R * Math.cos(t), zc + rz * Math.sin(t)]); }
      P.lathe(prof, C.bulbGlass, {seg: 28, glass: true, foot: false});
      P.tube([0, 0, 12.6], [0, 0, 16.2], .12, C.steel, {seg: 6});   // the filament: a stem, and a coil winding up round it
      const coil = []; for (let i = 0; i <= 36; i++) { const u = i / 36, a = u * Math.PI * 5; coil.push([Math.cos(a) * 1.5 * k, Math.sin(a) * 1.5 * k, 16 + u * 7.5]); }
      P.path(coil, .13, C.filament, {seg: 6});
    },
    vevorchest(P, w, h, it) {   // VEVOR 2-in-1 rolling tool chest (20.9 x 11 x 40.9 in, black): a top chest (lift-up lid, four drawers) on a rolling cabinet (a drawer over a door), aluminium pulls, a screwdriver rack on the left end, four casters
      const H = Math.max(20, hgt(it, 104)), k = H / 104, rw = Math.min(7.1, w * .118), x0 = -w / 2 + rw, x1 = w / 2, cx = (x0 + x1) / 2, bw = x1 - x0, fy = h / 2, bk = C.toolBlack;
      const zc = 10 * k, zt = 72.3 * k, zl = H - 6 * k;   // the cabinet from its casters up; the top chest; its lid
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) {   // casters: a wheel under a swivel bracket
        const x = cx + sx * Math.max(0, bw / 2 - 4.5), y = sy * Math.max(0, h / 2 - 4.5), r = Math.min(3.7, zc * .37);
        P.tube([x - 1.2, y, r], [x + 1.2, y, r], r, C.ink, {seg: 12});
        P(rect(x - 1.9, y - 2.2, x + 1.9, y + 2.2), r * 1.6, zc, C.steel);
      }
      const front = (z0, z1, pull) => {   // a drawer front with an aluminium pull along its top
        if (z1 - z0 < .6) return;
        P.slab(rect(x0 + 1.2, fy - .8, x1 - 1.2, fy), z0, z1, bk, .2);
        if (pull) P(rect(x0 + 3, fy, x1 - 3, fy + .9), Math.max(z0, z1 - 1.8 * k), z1 - .5 * k, C.alu);
      };
      P.slab(rect(x0, -h / 2, x1, fy - .8), zc, zt - .2, bk, .4);   // the cabinet
      front(zt - 9.5 * k, zt - .8 * k, true);   // its drawer
      if (zt - 10.3 * k > zc + 1) {   // and its door, with a handle and lock by its left edge
        P.slab(rect(x0 + 1.2, fy - .8, x1 - 1.2, fy), zc + .8 * k, zt - 10.3 * k, bk, .2);
        P(rect(x0 + 2.4, fy, x0 + 3.4, fy + 1.1), zc + 30 * k, zc + 42 * k, C.alu);
      }
      P(rect(x1 - 1.6, fy - .4, x1 - .4, fy + .5), zc + 2 * k, zt - 1 * k, C.ink);   // the lock bar down the right side
      P.slab(rect(-w / 2, -Math.min(13.65, h * .49), x0, Math.min(13.65, h * .49)), zt - 6 * k, zt - .5 * k, bk, .3);   // the screwdriver rack, on the left end
      if (P.fine) for (let i = 0; i < 6; i++) { const y = -Math.min(13.65, h * .49) * (1 - (i + .5) / 3), q = Math.min(.6, rw * .1); P.quad([[-w / 2 + rw / 2 - q, y - q, zt - .48 * k], [-w / 2 + rw / 2 + q, y - q, zt - .48 * k], [-w / 2 + rw / 2 + q, y + q, zt - .48 * k], [-w / 2 + rw / 2 - q, y + q, zt - .48 * k]], C.ink, [0, 0, 1]); }
      P.slab(rect(x0 + .3, -h / 2 + .3, x1 - .3, fy - .8), zt, zl, bk, .4);   // the top chest
      const n = 4, g = .35 * k, dh = (zl - zt - 1.5 * k) / n;
      for (let i = 0; i < n; i++) front(zt + .8 * k + i * dh + g, zt + .8 * k + (i + 1) * dh - g, true);
      P.slab(rect(x0 + .1, -h / 2 + .1, x1 - .1, fy - .4), zl, H, bk, .8, {rb: .2});   // the lid
      for (const sx of [-1, 1]) P(rect(sx < 0 ? x0 - .6 : x1, -3, sx < 0 ? x0 : x1 + .6, 3), zt + (zl - zt) * .55, zt + (zl - zt) * .55 + 2.2 * k, C.ink);   // carrying handles on the chest's ends
    },
    partsbin(P0, w, h, it) {   // VEVOR 60-drawer parts organizer (15 x 6.3 x 18.5 in): a black case, an orange frame on its front, ten rows of six clear drawers; on the wall at its height off the floor, or on the bench under it
      const z0 = (+it.base || 0) + (Number.isFinite(+it.zE) ? +it.zE : 0), P = P0.zmap(z => z + z0), H = Math.max(4, hgt(it, 47)), fd = Math.min(1.2, h * .08), fy = h / 2;
      P.slab(rect(-w / 2, -h / 2, w / 2, fy - fd), 0, H, C.binBlack, .3);   // the case
      P.slab(rect(-w / 2 + .2, fy - fd, w / 2 - .2, fy), .2, H - .2, C.binOrange, .2);   // the frame
      const mx = Math.min(1.3, w * .035), my = Math.min(1.6, H * .035), gx = Math.min(.55, w * .015), gy = Math.min(.55, H * .012), cw = (w - 2 * mx - 5 * gx) / 6, ch = (H - 2 * my - 9 * gy) / 10;
      if (cw > .3 && ch > .3) for (let r = 0; r < 10; r++) for (let c = 0; c < 6; c++) {
        const x = -w / 2 + mx + c * (cw + gx), z = my + r * (ch + gy);
        P(rect(x, fy - .2, x + cw, fy + .25), z, z + ch, C.binClear);   // a drawer's clear front, just proud of the frame
        if (P.fine) P(rect(x + cw * .35, fy + .25, x + cw * .65, fy + .7), z + ch * .06, z + ch * .2, C.binClear);   // its pull
      }
    },
    projscreen(P, w, h, it) {   // SPECSTAR 84 in motorized screen: a white case with end caps; the matte white picture (73.2 x 41.1 in) with black borders and a black drop above it, a weighted bar at the bottom; rolled up, only the bar shows under the case
      const e = elv(it, 106), H = Math.max(10, hgt(it, 134.1)), top = e + H, cd = Math.min(9.9, h), chh = Math.min(8.6, H * .3), cap = Math.min(2.5, w * .06), zc = top - chh;
      P.slab(rect(-w / 2 + cap, -cd / 2, w / 2 - cap, cd / 2), zc, top, C.caseWhite, Math.min(2.5, cd * .3, chh * .3));   // the case
      for (const s of [-1, 1]) P.slab(rect(s < 0 ? -w / 2 : w / 2 - cap, -cd / 2 - .2, s < 0 ? -w / 2 + cap : w / 2, cd / 2 + .2), zc - .2, top + .2, C.capGrey, Math.min(1, cap * .3));   // its end caps
      const fw = w * .8963, pw = w * .8724, yf = cd * .15, bar = Math.min(2.5, H * .03), bb = Math.min(2.5, H * .02);
      if (it.style === 'up') { P(rect(-fw / 2 - .8, yf - .7, fw / 2 + .8, yf + .7), zc - bar, zc, C.caseWhite); return; }   // rolled up
      const zb = e + bar, ph = Math.max(0, Math.min(pw * 9 / 16, zc - zb - bb)), zp = zb + bb, cloth = (x0, x1, z0, z1, col) => { if (x1 - x0 > .05 && z1 - z0 > .05) P(rect(x0, yf - .06, x1, yf + .06), z0, z1, col); };
      P(rect(-fw / 2 - .8, yf - .7, fw / 2 + .8, yf + .7), e, zb, C.caseWhite);   // the bottom bar
      cloth(-fw / 2, fw / 2, zb, zp, C.screenBlack);   // the border under the picture
      cloth(-pw / 2, pw / 2, zp, zp + ph, C.screenWhite);   // the picture
      for (const s of [-1, 1]) cloth(s < 0 ? -fw / 2 : pw / 2, s < 0 ? -pw / 2 : fw / 2, zp, zp + ph, C.screenBlack);   // the side borders
      cloth(-fw / 2, fw / 2, zp + ph, zc, C.screenBlack);   // the black drop from the case
    },
    custom(P, w, h, it) {   // your own object: a box, a rounded box or a cylinder, in its colour, at its height off the floor
      const e = elv(it, 0), H = Math.max(1, hgt(it, 60)), col = /^#?[0-9a-f]{6}$/i.test(String(it.color || '')) ? hex(it.color) : C.wood;
      const sh = it.shape === 'cyl' ? ellipse(0, 0, w / 2, h / 2, P.seg(36)) : it.shape === 'round' ? rrect(-w / 2, -h / 2, w / 2, h / 2, Math.min(w, h) * .18, P.cs + 1) : rect(-w / 2, -h / 2, w / 2, h / 2);
      P.slab(sh, e, e + H, col, Math.min(it.shape === 'round' ? 3 : 1, H * .25), {rb: e > 0 ? Math.min(1, H * .2) : 0});
    },
    printer(P0, w, h, it) {
      const b = +it.base || 0, P = zs(P0, hgt(it, b > 0 ? 24 : 113) / (b > 0 ? 24 : 113), b);
      if (b > 0) {   // on a desk, table or counter: a desktop printer with a paper feed at the back and a tray in front
        P.slab(rrect(-w / 2, -h / 2, w / 2, h / 2, 2, P.cs), b, b + 20, C.appliance, 1.5, {rb: .6});
        P.slab(rrect(-w / 2 + 1, -h / 2 + 1, w / 2 - 1, h / 2 - 6, 1.5, P.cs), b + 20, b + 23.5, C.steel, .8);
        P.slab(rect(-w * .3, h / 2 - 1, w * .3, h / 2 + 10), b + 8, b + 9, C.dark, .3);
        P.slab(rect(-w * .28, -h / 2 + 2, w * .28, -h / 2 + 3), b + 20, b + 33, C.dark, .3, {lean: -5});
        P.slab(rect(w * .15, h / 2 - 6, w / 2 - 3, h / 2 - .5), b + 20, b + 22, C.dark, .4, {lean: 1.5});
        return;
      }
      P.slab(rrect(-w / 2, -h / 2, w / 2, h / 2, 1.5, P.cs), 0, 56, C.cab, .6);   // on the floor: paper drawers, print engine, scanner, panel
      for (let i = 0; i < 3; i++) {
        const z0 = 3 + i * 17.5;
        P.slab(rect(-w / 2 + .6, h / 2, w / 2 - .6, h / 2 + 1), z0, z0 + 16.5, C.appliance, .3);
        pull(P, [-w * .2, h / 2 + 1, z0 + 12], [w * .2, h / 2 + 1, z0 + 12], .55);
      }
      P.slab(rrect(-w / 2, -h / 2, w / 2, h / 2, 1.5, P.cs), 56, 90, C.appliance, .8);
      P(rect(-w / 2 + 3, h / 2 - 14, w / 2 - 3, h / 2 + .2), 90, 97, C.dark);
      P.slab(rrect(-w / 2, -h / 2, w / 2, h / 2 - 14, 1.5, P.cs), 90, 100, C.appliance, .6);
      P.slab(rrect(-w / 2, -h / 2, w / 2, h / 2 - 2, 1.5, P.cs), 100, 111, C.cab, .6);
      P.slab(rrect(-w / 2 + .5, -h / 2 + .5, w / 2 - .5, h / 2 - 2.5, 1.5, P.cs), 111, 113, C.steel, .8);
      P.slab(rect(w * .05, h / 2 - 9, w / 2 - 3, h / 2 + 3), 104, 108, C.dark, .6, {lean: 0});
    },
  };

  /* ---------- the scene ---------- */
  function buildScene(model, o) {
    const t0 = performance.now();
    const defH = clamp(+model.defaultHeight || 250, 50, 2000);
    const solid = new Mesh(), glass = new Mesh(), lines = new Mesh(), shade = new Mesh(), trim = new Mesh(), labels = [], portals = [];   // trim: door and window details, kept out of the extent; portals: the glazed openings daylight comes in through, for renders
    let skipped = 0, minH = Infinity, maxH = 0;
    const P0 = (pts, z0, z1, col, top, pat, style) => { if (!prism(solid, pts, z0, z1, col, top, false, pat, style)) skipped++; };
    const num = (v, d) => (v === null || v === undefined || !isFinite(+v)) ? d : +v;
    const wallCol = o => /^#?[0-9a-f]{6}$/i.test(String(o.color || '')) ? hex(o.color) : C.wall, wallPat = o => PATTERNS.indexOf(o.pattern) > 0 ? PATTERNS.indexOf(o.pattern) : 0;
    const sides = (o, n) => {   // the two faces of a wall in their own colours (n: the wall's left side); its ends as the left side
      const F = o.faces; if (!F || !F.L || !F.R || !n || !isFinite(n.x) || !isFinite(n.y)) return null;
      const L = [wallCol(F.L), wallPat(F.L)], R = [wallCol(F.R), wallPat(F.R)];
      return (ex, ez) => { const d = ex * n.x + ez * n.y; return d > .5 ? L : d < -.5 ? R : null; };
    };
    for (const w of model.walls || []) {
      for (const part of w.parts || []) {   // a part can carry its own finishes, where a side changes along the wall
        const hh = clamp(num(part.h, defH), 50, 2000), src = part.faces ? part : w; minH = Math.min(minH, hh); maxH = Math.max(maxH, hh);
        P0(part.poly, 0, hh, wallCol(src), C.wallTop, wallPat(src), sides(src, w.n));
        if (!part.cut) softShadow(shade, part.poly, 15, .13, .95, false);   // a little darkness on the floor along the foot of each wall
      }
      for (const q of w.foot || []) softShadow(shade, q, 15, .13, .95, false);   // round parts cut where a finish changes: the whole piece
    }
    const doorFaces = [], doorRanges = [];   // panels on door leaves (built with the wall panels), and each door's pieces in trim
    for (const op of model.openings || []) {
      const q = op.quad, c = op.center, u = op.u, n = op.n, tr0 = trim.count;
      if (!q || q.length !== 4 || !c || !u || !n || !(op.width > 0)) { skipped++; continue; }
      const wallH = clamp(num(op.wallH, defH), 50, 2000), t = (op.thickness || 10) / 2;
      const at = (fx, fy) => p => ({x: c.x + u.x * p.x * fx + n.x * p.y * fy, y: c.y + u.y * p.x * fx + n.y * p.y * fy});
      const box = (map, x0, y0, x1, y1, z0, z1, col, mesh) => { const m = mesh || trim, s0 = m.count; if (!prism(m, rect(x0, y0, x1, y1).map(map), z0, z1, col)) skipped++; else if (m !== glass) tagMaterials(m, s0); };
      if (op.type === 'window') {
        const sill = clamp(num(op.sill, 90), 0, wallH), top = clamp(num(op.head, sill + 120), sill, wallH);
        if (sill > .5) { P0(q, 0, sill, wallCol(op), C.sill, wallPat(op), sides(op, n)); softShadow(shade, q, 15, .13, .95, false); }
        if (top < wallH - .5) P0(q, top, wallH, wallCol(op), C.wallTop, wallPat(op), sides(op, n));
        if (top - sill > .5) {   // glass in a frame, a mullion on wide windows, and a sill board on each face
          const W = op.width / 2 - 1.5, a = [c.x - u.x * W, sill, c.y - u.y * W], b = [c.x + u.x * W, sill, c.y + u.y * W];
          glass.quad(a, b, [b[0], top, b[2]], [a[0], top, a[2]], [n.x, 0, n.y], C.glass);
          portals.push(...a, ...b, b[0], top, b[2], ...a, b[0], top, b[2], a[0], top, a[2]);
          const m = at(1, 1), W2 = op.width / 2, fw = Math.min(5, W2 * .2, (top - sill) * .2), fd = Math.min(7, t * 1.4);
          if (fw > .5) {
            box(m, -W2, -fd / 2, -W2 + fw, fd / 2, sill, top, C.frame); box(m, W2 - fw, -fd / 2, W2, fd / 2, sill, top, C.frame);
            box(m, -W2 + fw, -fd / 2, W2 - fw, fd / 2, sill, sill + fw, C.frame); box(m, -W2 + fw, -fd / 2, W2 - fw, fd / 2, top - fw, top, C.frame);
            if (op.width > 110 && top - sill > 3 * fw) box(m, -fw * .4, -fd / 2 + .5, fw * .4, fd / 2 - .5, sill + fw, top - fw, C.frame);
          }
          if (sill > 3) for (const s of [-1, 1]) box(m, -W2 - 3, s < 0 ? -t - 3.5 : t - .5, W2 + 3, s < 0 ? -t + .5 : t + 3.5, sill - 2.5, sill, C.casing);
        }
      } else {
        const top = clamp(num(op.head, Math.min(210, wallH * .86)), 10, wallH);   // head height of doors and openings
        if (top < wallH - .5) P0(q, top, wallH, wallCol(op), C.wallTop, wallPat(op), sides(op, n));
        const W = op.width, fx = op.hinge ? -1 : 1, fy = op.swing ? -1 : 1, map = at(fx, fy);
        const leaf = (x0, y0, x1, y1, col, mesh) => box(map, x0, y0, x1, y1, 1, top - 1, col, mesh);
        /* a door's own finish: paint (with its pattern) instead of the wood, and a panel or wallpaper on both faces of each leaf */
        const df = op.fin && typeof op.fin === 'object' ? op.fin : null, dCol = df && /^#?[0-9a-f]{6}$/i.test(String(df.color || '')) ? hex(df.color) : null;
        const dPat = df && PATTERNS.indexOf(df.pattern) > 0 ? PATTERNS.indexOf(df.pattern) : 0, dPanel = df && typeof df.panel === 'string' && model.finishes && model.finishes[df.panel] ? df.panel : null;
        /* a leaf turns about its hinge on the face it opens to: 90° open, 45° half open, 0° closed (in the opening, flush with that face).
         * leafAt(hx, dir) maps a point k across the leaf's 4 cm and s along it from the hinge into the opening's frame; dir is the way
         * the leaf runs when closed (+1 from the left jamb, -1 from the right) */
        const st = op.state === 'half' || op.state === 'closed' ? op.state : 'open', ang = (st === 'half' ? 45 : st === 'closed' ? 0 : 90) * Math.PI / 180;
        const cs = Math.cos(ang), sn = Math.sin(ang), leafLen = L0 => st === 'open' ? L0 * .97 : L0 - .6;
        const leafAt = (hx, dir) => (k, s) => ({x: hx + dir * (s * cs + k * sn), y: -t - s * sn + k * cs});
        const lbox = (F, k0, k1, s0, s1, z0, z1, col) => { const m = trim, s00 = m.count; if (!prism(m, [F(k0, s0), F(k1, s0), F(k1, s1), F(k0, s1)].map(map), z0, z1, col)) skipped++; else tagMaterials(m, s00); };
        const wv = v => { const a = map(v), b = map({x: 0, y: 0}); return {x: a.x - b.x, y: a.y - b.y}; };   // a direction in the opening's frame, in the plan's
        const doorLeaf = (F, L) => {
          if (!dCol && !dPat) lbox(F, 0, 4, 0, L, 1, top - 1, C.door);
          else if (!prism(trim, [F(0, 0), F(4, 0), F(4, L), F(0, L)].map(map), 1, top - 1, dCol || C.door, null, false, dPat)) skipped++;   // painted: no wood grain
          if (dPanel) {   // its two faces; the panel runs along the leaf from the hinge
            const o0 = F(0, 0), e = wv({x: F(0, 1).x - o0.x, y: F(0, 1).y - o0.y}), m = wv({x: F(1, 0).x - o0.x, y: F(1, 0).y - o0.y});
            for (const [k, s] of [[0, -1], [4, 1]]) doorFaces.push({f: dPanel, o: map(F(k, 0)), u: e, n: {x: m.x * s, y: m.y * s}, rects: [[0, L, 1, top - 1]], t: 1.2, door: op.id});
          }
        };
        const lever = (F, ka, kb, s) => {   // a rose and a lever on both faces of a leaf (at k = ka and kb), s along it, pointing to the hinge
          if (top < 110) return;
          for (const [k, g] of [[ka, -1], [kb, 1]]) {
            const o = v => k + g * v, lo = (p, q2) => Math.min(o(p), o(q2)), hi = (p, q2) => Math.max(o(p), o(q2));
            lbox(F, lo(0, 1), hi(0, 1), s - 2.6, s + 2.6, 97.4, 102.6, C.handle);
            lbox(F, lo(1, 5), hi(1, 5), s - .8, s + .8, 99.2, 100.8, C.handle);
            lbox(F, lo(4, 5.6), hi(4, 5.6), s - 11, s + .9, 99, 101, C.handle);
          }
        };
        if (op.type !== 'open') {   // casings around the opening, on both faces of the wall
          const cw = 6, cz = Math.min(top + cw, wallH);
          for (const s of [-1, 1]) {
            const ya = s < 0 ? -t - 1.4 : t, yb = s < 0 ? -t : t + 1.4;
            box(map, -W / 2 - cw, ya, -W / 2, yb, 0, cz, C.casing); box(map, W / 2, ya, W / 2 + cw, yb, 0, cz, C.casing);
            if (cz > top + .5) box(map, -W / 2, ya, W / 2, yb, top, cz, C.casing);
          }
        }
        const e = dPanel ? 1.2 : 0;
        if (op.type === 'door') { const F = leafAt(-W / 2, 1), L = leafLen(W); doorLeaf(F, L); lever(F, -e, 4 + e, L - 7); }
        else if (op.type === 'door2') {
          const L = leafLen(W / 2);
          for (const F of [leafAt(-W / 2, 1), leafAt(W / 2, -1)]) { doorLeaf(F, L); lever(F, -e, 4 + e, L - 7); }
        } else if (op.type === 'slide') {   // two glazed panels in slim frames; the one on the opening side slides behind the other (closed unless told)
          const pw = W * .56, ph = Math.max(2, t * .44), m0 = at(1, 1), pa = m0({x: -W / 2, y: 0}), pb = m0({x: W / 2, y: 0});
          const sh = op.state === 'open' ? W - pw : op.state === 'half' ? (W - pw) / 2 : 0;
          portals.push(pa.x, 1, pa.y, pb.x, 1, pb.y, pb.x, top - 1, pb.y, pa.x, 1, pa.y, pb.x, top - 1, pb.y, pa.x, top - 1, pa.y);
          for (const [x0, x1, y0, y1] of [[-W / 2 + sh, -W / 2 + pw + sh, -ph - .5, -.5], [W / 2 - pw, W / 2, .5, .5 + ph]]) {
            leaf(x0, y0, x1, y1, C.glass, glass);
            box(map, x0, y0 - .3, x0 + 4, y1 + .3, 1, top - 1, C.frame); box(map, x1 - 4, y0 - .3, x1, y1 + .3, 1, top - 1, C.frame);
            box(map, x0 + 4, y0 - .3, x1 - 4, y1 + .3, 1, 7, C.frame); box(map, x0 + 4, y0 - .3, x1 - 4, y1 + .3, top - 6, top - 1, C.frame);
          }
        }
      }
      if ((op.type === 'door' || op.type === 'door2') && op.id && trim.count > tr0) doorRanges.push({id: String(op.id), s0: tr0, s1: trim.count});   // its leaves, casings and handles
    }
    const wallEnd = solid.count;   // everything so far is wall (and the wall above and below openings); room floors next
    const FLOOR_ID = {wood: 28, carpet: 30, tile: 31, concrete: 32};
    for (const r of model.rooms || []) {
      const fid = Object.prototype.hasOwnProperty.call(FLOOR_ID, r.floor) ? FLOOR_ID[r.floor] : 0, f0 = solid.v.length / 10;
      if (!flat(solid, r.pts, .6, fid ? hex(r.color) : floorColor(r.color))) { skipped++; continue; }
      if (fid) {   // wood boards run the long way of the room
        const xs = r.pts.map(q => q.x), ys = r.pts.map(q => q.y);
        tagId(solid, f0, fid === 28 && Math.max(...xs) - Math.min(...xs) < Math.max(...ys) - Math.min(...ys) ? 29 : fid);
      }
      if (r.label && isFinite(r.label.x) && isFinite(r.label.y)) labels.push({name: String(r.name || ''), x: r.label.x, y: r.label.y});
    }
    const floorEnd = solid.count;
    const NI = (model.items || []).length, q = o.quality || (NI > 220 ? .45 : NI > 90 ? .7 : 1);   // less detail when there are many objects
    const itemRanges = [];   // [{id, i, s0, s1}]: each object's vertices in solid
    const gfxFaces = [], gfxDefs = {};   // wall graphics: each one's picture, put on with the wall panels, and its finish
    for (const it of model.items || []) {
      const f = ITEM[it.type];
      if (!f || !(it.w > 0 && it.h > 0 && isFinite(it.x) && isFinite(it.y))) { skipped++; continue; }
      if (!o.furniture && (it.cat === 2 || it.cat === 3 || it.cat === 5 || it.cat === 6)) continue;   // kitchen and bath, furniture, office, custom objects
      if (o.people === false && it.cat === 4) continue;
      const r = (+it.rot || 0) * Math.PI / 180, cs = Math.cos(r), sn = Math.sin(r), fl = it.flip ? -1 : 1;
      const xf = p => ({x: it.x + p.x * fl * cs - p.y * sn, y: it.y + p.x * fl * sn + p.y * cs});
      const ctx = {solid, glass, shade, xf, q, base: Math.max(0, num(it.base, 0)), foot: [], pad: null, skipped: 0, locked: false};
      const s0 = solid.count;
      MATX = null;
      try {
        if (it.type === 'graphic') wallGraphic(it, xf, model, solid, gfxFaces, gfxDefs);
        else { f(makeKit(ctx), it.w, it.h, it, clamp(num(it.ceil, defH), 50, 2000)); finishItem(ctx, it); }
      } catch (e) { skipped++; }
      MATX = null;
      if (solid.count > s0) itemRanges.push({id: it.id, i: itemRanges.length, s0, s1: solid.count});
      skipped += ctx.skipped;
    }
    // extent of what was built, then the ground and a 1 m (or 3 ft) grid around it
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < solid.v.length; i += 10) { const x = solid.v[i], z = solid.v[i + 2]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; }
    const empty = !isFinite(x0), trimAt = solid.count;
    for (let i = 0; i < trim.v.length; i++) solid.v.push(trim.v[i]);
    for (const r of doorRanges) { r.s0 += trimAt; r.s1 += trimAt; }
    if (empty) { x0 = -300; x1 = 300; z0 = -300; z1 = 300; }
    const size = Math.max(x1 - x0, z1 - z0, 100), pad = Math.max(300, size * .6);
    const gx0 = x0 - pad, gx1 = x1 + pad, gz0 = z0 - pad, gz1 = z1 + pad;
    if (!o.bare) {   // a bare build is one object on its own, being moved: no ground under it
      solid.quad([gx0, 0, gz0], [gx1, 0, gz0], [gx1, 0, gz1], [gx0, 0, gz1], [0, 1, 0], C.ground);
      const step = o.units === 'ftin' || o.units === 'in' ? 91.44 : 100;
      for (let x = Math.ceil(gx0 / step) * step; x <= gx1; x += step) { lines.vert([x, .3, gz0], [0, 1, 0], C.grid); lines.vert([x, .3, gz1], [0, 1, 0], C.grid); }
      for (let z = Math.ceil(gz0 / step) * step; z <= gz1; z += step) { lines.vert([gx0, .3, z], [0, 1, 0], C.grid); lines.vert([gx1, .3, z], [0, 1, 0], C.grid); }
    }
    const pack = m => { const a = new Float32Array(m.v); let bad = 0; for (let i = 0; i < a.length; i++) if (!isFinite(a[i])) { a[i] = 0; bad++; } return {data: a, count: m.count, bad}; };
    const S = pack(solid), G = pack(glass), L = pack(lines), D = pack(shade);
    const H = maxH || defH, cv = buildCovers(model, [...doorFaces, ...gfxFaces], gfxDefs);
    return {solid: S, glass: G, lines: L, shade: D, portals: new Float32Array(portals), ranges: {walls: wallEnd, floors: floorEnd}, itemRanges, doorRanges, covers: cv.covers, coverSkipped: cv.skipped, coverFlat: cv.flat, labels, empty, H, minH: isFinite(minH) ? minH : H, skipped,
      nonFinite: S.bad + G.bad + L.bad + D.bad + cv.covers.reduce((n, c) => n + c.bad, 0),
      box: {x0, x1, z0, z1, y0: 0, y1: H}, buildMs: performance.now() - t0};
  }

  /* ---------- wall panels and wallpaper ----------
   * model.finishes: {id: {type, w, h (one panel, cm), t (thickness), col, col2, pitch, slat, depth, dir, grain, sheen, metal, frames, seam, vary, imgW, imgH, img}}
   * model.panels: [{f: id, o: {x, y} (where the panel starts, on the wall's face), u: {x, y} (along the wall), n: {x, y} (out of the face),
   *   rects: [[u0, u1, z0, z1], ...]} — u from o, z up from the floor, both cm.
   * Slats on felt are built as real slats. Everything else (grooves, boards, raised panels, facets, bamboo, wood grain, pictures)
   * is worked out for each pixel by PANEL_FS from where on the panel it is. */
  const PTYPES = ['slat', 'flute', 'print', 'shiplap', 'wainscot', 'geo', 'tri', 'facet', 'bamboo', 'image', 'planks', 'diamond', 'lines', 'subway', 'linear', 'hex', 'graphic'];   // graphic: a wall graphic's picture, cut out where it's see-through
  const RELIEF = {diamond: 1, lines: 1, subway: 1, linear: 1, hex: 1};   // tiles whose relief comes from a drawn height map (see reliefMap)
  const MOSAIC = {linear: 1, hex: 1};   // mosaics that also have a drawn colour map: every tile its own stone, metal or glass
  const GROUT = .2;   // subway tiles: the grout line between them, cm
  /* Art3d tiles, traced from the maker's photos, in fractions of one tile (left to right, top to bottom).
   * DIAMOND: 12 pyramids, each [apex, ...base corners]. LINES: raised bars, each [x1, y1, x2, y2, width]. */
  const DIAMOND = [[[0.1038,0.0816],[0.002,0.002],[0.2666,0],[0.1649,0.3297],[0,0.2923]],[[0.4328,0.119],[0.3005,0.002],[0.6893,0.0034],[0.4722,0.4099],[0.1886,0.3433]],[[0.7313,0.2835],[0.7096,0.0068],[0.8039,0.3148],[0.4953,0.4079]],[[0.9688,0.0836],[0.7415,0.002],[0.9993,0.0034],[0.9973,0.3161],[0.8351,0.3229]],[[0.0244,0.5337],[0.002,0.3093],[0.1567,0.3589],[0.1153,0.4847],[0.1499,0.639],[0,0.6798]],[[0.3718,0.4752],[0.1866,0.3515],[0.4905,0.4487],[0.4885,0.5595],[0.1839,0.6411],[0.1323,0.4738]],[[0.7212,0.5269],[0.502,0.4371],[0.8026,0.3447],[0.8521,0.5078],[0.808,0.6322],[0.502,0.5472]],[[0.9539,0.4555],[0.8467,0.3515],[0.9959,0.3093],[0.9946,0.6832],[0.8412,0.6322],[0.8806,0.4963]],[[0.0339,0.9143],[0.002,0.7206],[0.1649,0.6764],[0.2598,0.9973],[0,0.9973]],[[0.2687,0.7138],[0.1967,0.6818],[0.5054,0.5894],[0.2924,0.9925]],[[0.5672,0.877],[0.5278,0.588],[0.8114,0.6547],[0.7313,0.9959],[0.3107,0.9946]],[[0.8976,0.9143],[0.8365,0.6662],[0.9993,0.7036],[0.9993,0.9993],[0.7347,0.9959]]];
  const LINES = [[0.0898,0.1348,0.1934,-0.0059,0.0635],[0.0137,0.1094,0.1367,0.1465,0.0635],[0.1504,0.1445,0.1484,0.9883,0.0533],[0.1604,0.1567,0.3324,0.1976,0.0749],[0.0052,0.2585,0.1368,0.2241,0.0889],[0.0095,0.4177,0.1333,0.3806,0.0686],[0.0015,0.5884,0.4945,0.0823,0.0686],[0.4004,0.002,0.4961,0.0938,0.0635],[0.5742,0.0,0.4648,0.3438,0.0609],[0.4785,0.0898,0.6523,0.293,0.0609],[0.5664,0.3063,0.6163,0.2423,0.0711],[0.7236,0.0,0.71,0.2773,0.0508],[0.7676,0.0,0.7578,0.2773,0.0508],[0.8594,0.0,0.7578,0.9932,0.066],[0.8838,0.0645,0.9941,0.0977,0.0533],[0.8515,0.4723,1.0038,0.4148,0.0647],[0.6738,0.3438,0.7666,0.4609,0.0559],[0.1416,1.0697,0.5443,0.3665,0.0838],[0.2598,0.8617,0.5422,0.3701,0.0813],[0.1554,0.715,0.3255,0.6679,0.0673],[0.3093,0.7616,0.7167,0.8485,0.0609],[0.4297,0.582,0.7617,0.4707,0.0635],[0.3895,0.6261,0.6822,0.5415,0.0686],[0.7137,0.5113,0.6249,0.8076,0.0609],[0.584,0.8418,0.5566,0.9766,0.0508],[0.625,0.8418,0.5977,0.9766,0.0508],[0.0273,0.7643,0.1291,0.7279,0.0609],[0.0332,0.7773,0.123,0.8955,0.0508],[0.0117,0.9219,0.1309,0.9326,0.0698],[0.2852,0.8301,0.418,0.9883,0.0584],[0.8039,0.5612,0.9603,0.6523,0.0686],[0.8027,0.7344,0.9863,0.5586,0.0508],[0.8008,0.7812,0.7871,0.9932,0.0508],[0.8838,0.7051,0.8477,0.9932,0.0508],[0.9395,0.6396,0.9082,0.9932,0.0508],[0.79,0.8389,0.8672,0.8594,0.0508],[0.9111,0.8701,0.9854,0.8906,0.0508],[0.8008,0.7881,0.8828,0.708,0.0508],[0.9355,0.6562,0.9883,0.752,0.0508],[0.1426,0.4385,0.9883,0.2461,0.0863]];
  /* a tile's height map, worked out once: RGBA, R and G the surface's slope (as a normal), B how much light reaches it, A its height.
   * size in cm (one tile, or for subway tiles one repeat: a tile long and two rows high), depth in cm (how far the relief stands out) */
  const reliefCache = new Map();
  function reliefMap(kind, wcm, hcm, depth, fin) {
    const jw = fin && fin.joint > 0 ? fin.joint : GROUT, key = kind + ':' + wcm + ':' + hcm + ':' + depth + ':' + jw + (fin && MOSAIC[kind] ? ':' + [fin.pitch, fin.slat, fin.col, fin.col2, fin.vary].join(':') : '');
    if (reliefCache.has(key)) return reliefCache.get(key);
    const N = kind === 'lines' || MOSAIC[kind] ? 1024 : 512, h = new Float32Array(N * N);
    let alb = null;
    if (MOSAIC[kind]) alb = mosaicMaps(kind, N, wcm, hcm, depth, jw, fin, h);
    else if (kind === 'subway') {   // rows of tiles, each row half a tile along from the last; a rounded edge into the grout, a slight swell in the middle
      const bl = wcm, bh = hcm / 2, R = Math.min(.35, bh * .1);
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const X = (x + .5) / N * wcm, Y = (y + .5) / N * hcm, row = Y < bh ? 0 : 1, yl = Y - row * bh, xl = ((X + row * bl / 2) % bl + bl) % bl;
        const e = Math.min(xl, bl - xl, yl, bh - yl) - jw / 2; if (e <= 0) continue;
        const k = Math.min(1, e / R), edge = Math.sin(k * Math.PI / 2), cx = xl / bl * 2 - 1, cy = yl / bh * 2 - 1;
        h[y * N + x] = depth * edge * (.88 + .12 * (1 - cx * cx) * (1 - cy * cy));
      }
    } else if (kind === 'diamond') {
      for (const P of DIAMOND) {
        const A = {x: P[0][0] * N, y: P[0][1] * N}, B = P.slice(1).map(q => ({x: q[0] * N, y: q[1] * N}));
        let x0 = N, x1 = 0, y0 = N, y1 = 0; for (const q of B) { x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y); }
        const tris = B.map((q, i) => { const r = B[(i + 1) % B.length], ar = (q.x - A.x) * (r.y - A.y) - (r.x - A.x) * (q.y - A.y); return {q, r, ar}; }).filter(o => Math.abs(o.ar) > 1e-6);
        for (let y = Math.max(0, Math.floor(y0)); y < Math.min(N, Math.ceil(y1)); y++) for (let x = Math.max(0, Math.floor(x0)); x < Math.min(N, Math.ceil(x1)); x++) {
          const px = x + .5, py = y + .5;
          for (const {q, r, ar} of tris) {   // inside the facet (apex, q, r): its three weights are all positive
            const wA = ((q.x - px) * (r.y - py) - (r.x - px) * (q.y - py)) / ar, wQ = ((r.x - px) * (A.y - py) - (A.x - px) * (r.y - py)) / ar, wR = 1 - wA - wQ;
            if (wA >= -1e-6 && wQ >= -1e-6 && wR >= -1e-6) { h[y * N + x] = Math.max(h[y * N + x], depth * wA); break; }
          }
        }
      }
    } else {
      const bev = Math.max(2, .7 / wcm * N);   // bevels about 7 mm wide
      for (const [ax, ay, bx, by, bw] of LINES) {
        const x1 = ax * N, y1 = ay * N, x2 = bx * N, y2 = by * N, w = bw * N, L = Math.hypot(x2 - x1, y2 - y1); if (L < 1) continue;
        const ux = (x2 - x1) / L, uy = (y2 - y1) / L, cx = (x1 + x2) / 2, cy = (y1 + y2) / 2, r = w / 2 + 1;
        const X0 = Math.max(0, Math.floor(Math.min(x1, x2) - r)), X1 = Math.min(N, Math.ceil(Math.max(x1, x2) + r)), Y0 = Math.max(0, Math.floor(Math.min(y1, y2) - r)), Y1 = Math.min(N, Math.ceil(Math.max(y1, y2) + r));
        for (let y = Y0; y < Y1; y++) for (let x = X0; x < X1; x++) {
          const dx = x + .5 - cx, dy = y + .5 - cy, a = dx * ux + dy * uy, b = -dx * uy + dy * ux;
          const k = Math.min(w / 2 - Math.abs(b), L / 2 - Math.abs(a)) / bev; if (k <= 0) continue;
          const v = depth * Math.min(1, k); if (v > h[y * N + x]) h[y * N + x] = v;
        }
      }
    }
    // light that reaches a point: less in grooves next to tall relief (height against a blurred height), wrapping round the tile's edges
    const blur = (src, r) => {
      const tmp = new Float32Array(N * N), out = new Float32Array(N * N), n = 2 * r + 1;
      for (let y = 0; y < N; y++) { let s = 0; for (let i = -r; i <= r; i++) s += src[y * N + ((i % N) + N) % N]; for (let x = 0; x < N; x++) { tmp[y * N + x] = s / n; s += src[y * N + (x + r + 1) % N] - src[y * N + ((x - r) % N + N) % N]; } }
      for (let x = 0; x < N; x++) { let s = 0; for (let i = -r; i <= r; i++) s += tmp[(((i % N) + N) % N) * N + x]; for (let y = 0; y < N; y++) { out[y * N + x] = s / n; s += tmp[((y + r + 1) % N) * N + x] - tmp[(((y - r) % N + N) % N) * N + x]; } }
      return out;
    };
    const fine = kind === 'subway' || MOSAIC[kind], rad = Math.max(2, Math.round((fine ? .3 : 1.2) / wcm * N)), bl = blur(blur(h, rad), rad);   // grout lines are only shaded close to the tiles
    const img = new Uint8ClampedArray(N * N * 4), sx = wcm / N, sy = hcm / N;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const i = y * N + x, hx = (h[y * N + (x + 1) % N] - h[y * N + (x + N - 1) % N]) / (2 * sx), hy = (h[((y + 1) % N) * N + x] - h[((y + N - 1) % N) * N + x]) / (2 * sy);
      const l = Math.hypot(hx, hy, 1), ao = Math.max(fine ? .8 : .45, Math.min(1, 1 - (bl[i] - h[i]) / Math.max(depth, .01) * .9));   // shallow grout lines stay light
      img[i * 4] = Math.round((-hx / l * .5 + .5) * 255); img[i * 4 + 1] = Math.round((-hy / l * .5 + .5) * 255);
      img[i * 4 + 2] = Math.round(ao * 255); img[i * 4 + 3] = Math.round(h[i] / Math.max(depth, .01) * 255);
    }
    const out = {N, data: img, alb}; reliefCache.set(key, out); return out;
  }
  /* mosaics: the heights (into h) and the colours (returned, RGBA: A how glossy) of one repeat, wcm x hcm, that tiles seamlessly.
   * linear: rows pitch cm high of strips about slat cm long, each white marble, dark marble, brushed metal or plain grey.
   * hex: hexagons pitch cm across their flats, in rows half a tile along, white marble with a share (vary) of grey-veined ones, domed.
   * The joints are col2. */
  const hsh = (a, b) => { let x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return x - Math.floor(x); };
  function vnoise(x, y, px, py) {   // value noise, wrapping every px, py cells (so the repeat has no seams)
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const g = (i, j) => hsh(((i % px) + px) % px, ((j % py) + py) % py);
    return (g(xi, yi) * (1 - sx) + g(xi + 1, yi) * sx) * (1 - sy) + (g(xi, yi + 1) * (1 - sx) + g(xi + 1, yi + 1) * sx) * sy;
  }
  const fbm = (x, y, px, py) => vnoise(x, y, px, py) * .5 + vnoise(x * 2, y * 2, px * 2, py * 2) * .25 + vnoise(x * 4, y * 4, px * 4, py * 4) * .15 + vnoise(x * 8, y * 8, px * 8, py * 8) * .1;
  function mosaicMaps(kind, N, wcm, hcm, depth, jw, fin, h) {
    const alb = new Uint8ClampedArray(N * N * 4), base = hex(fin.col || 'ebeae7'), joint = hex(fin.col2 || 'f0f0ee');
    const mix3 = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
    const dark = mix3(base, [.38, .37, .38], .72), metal = mix3(base, [.74, .76, .79], .8), grey = mix3(base, [.5, .51, .53], .82), greyM = mix3(base, [.62, .61, .62], .5);
    const BIG = 1 << 20;
    const marble = (lx, ly, id, dk) => {   // veins in the tile's own coordinates (cm): a few thin wandering lines, and a cloudy tone
      const q = fbm(lx * .32 + id * 7.31, ly * .32 + id * 3.17, BIG, BIG), ang = hsh(id, 4.4) * Math.PI, ca = Math.cos(ang), sa = Math.sin(ang);
      const v = Math.abs(Math.sin((lx * ca + ly * sa) * (dk ? .9 : .45) + q * 7 + id * 3.1));
      return (1 - Math.min(1, v / (dk ? .2 : .07))) * (dk ? .5 : .7) + (q - .5) * (dk ? .4 : .14);
    };
    const put = (i, c, k, gl) => { alb[i * 4] = Math.max(0, Math.min(255, c[0] * k * 255)); alb[i * 4 + 1] = Math.max(0, Math.min(255, c[1] * k * 255)); alb[i * 4 + 2] = Math.max(0, Math.min(255, c[2] * k * 255)); alb[i * 4 + 3] = gl * 255; };
    if (kind === 'linear') {
      const rows = Math.max(1, Math.round(hcm / fin.pitch)), rh = hcm / rows, L = Math.max(rh * 1.5, fin.slat), rowCuts = [];
      for (let r = 0; r < rows; r++) {   // where the strips of each row start: sorted, in [0, wcm); the last strip runs round to the first
        const s0 = hsh(r, 3.3) * L, cuts = [s0 % wcm];
        for (let x = s0, n = 0; n < 200; n++) { x += L * (.55 + hsh(r, n + .5) * .9); if (x > s0 + wcm - L * .45) break; cuts.push(x % wcm); }
        rowCuts.push(cuts.sort((p, q) => p - q));
      }
      const R = Math.min(.18, rh * .12);
      for (let y = 0; y < N; y++) {
        const Y = (y + .5) / N * hcm, r = Math.min(rows - 1, Math.floor(Y / rh)), yl = Y - r * rh, cuts = rowCuts[r], nc = cuts.length;
        for (let x = 0; x < N; x++) {
          const X = (x + .5) / N * wcm, i = y * N + x;
          let j = -1; while (j + 1 < nc && cuts[j + 1] <= X) j++;
          const jj = j < 0 ? nc - 1 : j, a = j < 0 ? cuts[nc - 1] - wcm : cuts[j], b = j + 1 < nc ? cuts[j + 1] : cuts[0] + wcm, xl = X - a, len = b - a;
          const e = Math.min(xl, len - xl, yl, rh - yl) - jw / 2;
          if (e <= 0) { put(i, joint, 1, .08); continue; }
          const id = r * 97 + jj + 1, m = hsh(id, 7.7), k2 = Math.min(1, e / R);
          h[i] = depth * Math.sin(k2 * Math.PI / 2) * (.9 + .1 * (1 - Math.pow(xl / len * 2 - 1, 2)));
          if (m < .38) put(i, mix3(base, [.55, .55, .57], Math.max(0, marble(xl, yl, id, false))), 1, .85);   // white marble
          else if (m < .6) put(i, mix3(dark, [.8, .79, .8], Math.max(0, marble(xl * .6, yl * 2.2, id, true))), 1, .85);   // dark marble, streaked along the strip
          else if (m < .84) put(i, metal, .9 + vnoise(xl * .6 + id, yl * 14, BIG, BIG) * .18, 1);   // brushed metal: fine lines along the strip
          else { const s = hsh(Math.floor(xl * 25) + id, Math.floor(yl * 25)); put(i, grey, s > .965 ? 1.35 : .98 + s * .04, .9); }   // grey, a little sparkle
        }
      }
    } else {
      const W = fin.pitch, rp = W * Math.sqrt(3) / 2, cols = Math.max(1, Math.round(wcm / W)), rows = Math.max(2, Math.round(hcm / rp / 2) * 2), ri = (W - jw) / 2;
      for (let y = 0; y < N; y++) {
        const Y = (y + .5) / N * hcm, r0 = Math.floor(Y / rp);
        for (let x = 0; x < N; x++) {
          const X = (x + .5) / N * wcm, i = y * N + x;
          let best = 1e9, bc = 0, br = 0, bdx = 0, bdy = 0;
          for (let r = r0 - 1; r <= r0 + 1; r++) {   // the nearest hexagon centre (every other row half a tile along)
            const off = (((r % 2) + 2) % 2) * W / 2, c0 = Math.floor((X - off) / W);
            for (let c = c0 - 1; c <= c0 + 1; c++) { const cx = off + (c + .5) * W, cy = (r + .5) * rp, d = (X - cx) ** 2 + (Y - cy) ** 2; if (d < best) { best = d; bc = c; br = r; bdx = X - cx; bdy = Y - cy; } }
          }
          const ax = Math.abs(bdx), ay = Math.abs(bdy), d = Math.max(ax, ax * .5 + ay * .8660254), e = ri - d;   // flat sides left and right, points up and down
          if (e <= 0) { put(i, joint, 1, .08); continue; }
          const id = (((bc % cols) + cols) % cols) * 31 + (((br % rows) + rows) % rows) + 1, k2 = Math.min(1, e / Math.min(.35, ri * .2)), dd = d / ri;
          h[i] = depth * Math.sin(k2 * Math.PI / 2) * (.72 + .28 * (1 - dd * dd));   // domed glass
          const gt = hsh(id, 2.9) < fin.vary, v = marble(bdx, bdy, id, gt);
          put(i, gt ? mix3(greyM, [.4, .39, .41], Math.max(0, v)) : mix3(base, [.6, .6, .62], Math.max(0, v)), 1, .95);
        }
      }
    }
    return alb;
  }
  function reliefTexture(gl, map, aniso) {
    const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, map.N, map.N, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(map.data.buffer));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.generateMipmap(gl.TEXTURE_2D);
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
    return tex;
  }
  /* one repeat of a mosaic, cm: a whole number of rows, and of hexagons across, about 40 cm */
  const mosaicBlock = fin => fin.type === 'hex' ? [Math.max(1, Math.round(40 / fin.pitch)) * fin.pitch, Math.max(2, Math.round(40 / (fin.pitch * Math.sqrt(3) / 2) / 2) * 2) * fin.pitch * Math.sqrt(3) / 2]
    : [40, Math.max(1, Math.round(40 / fin.pitch)) * fin.pitch];
  const reliefKey = fin => !RELIEF[fin.type] ? '' : fin.type === 'subway' ? 'relief:subway:' + fin.pitch + ':' + fin.slat + ':' + fin.depth + ':' + fin.joint
    : MOSAIC[fin.type] ? 'relief:' + fin.type + ':' + [fin.pitch, fin.slat, fin.depth, fin.joint, fin.col, fin.col2, fin.vary].join(':') : 'relief:' + fin.type + ':' + fin.w + ':' + fin.h + ':' + fin.depth;
  const reliefFor = fin => fin.type === 'subway' ? reliefMap('subway', fin.pitch, fin.slat * 2, fin.depth, fin) : MOSAIC[fin.type] ? reliefMap(fin.type, ...mosaicBlock(fin), fin.depth, fin) : reliefMap(fin.type, fin.w, fin.h, fin.depth);
  function albedoTexture(gl, map, aniso) {   // a mosaic's colours, as a texture beside its relief
    if (!map || !map.alb) return null;
    return reliefTexture(gl, {N: map.N, data: map.alb}, aniso);
  }
  const SLAT_BUDGET = 12000;   // slat pieces in a scene before the rest are drawn flat
  class PMesh {   // x y z, nx ny nz, u v (cm on the panel), kind, along-the-wall direction
    constructor() { this.v = []; }
    vert(p, n, t, k, U) { this.v.push(p[0], p[1], p[2], n[0], n[1], n[2], t[0], t[1], k, U[0], U[1], U[2]); }
    get count() { return this.v.length / 12; }
  }
  function panelFin(f) {   // a finish with every number in range, whatever the model says
    f = f || {};
    const N = (v, d, a, b) => { v = +v; return isFinite(v) ? clamp(v, a, b) : d; };
    const type = PTYPES.includes(f.type) ? f.type : 'flute', t = N(f.t, 1, .05, 30), pitch = N(f.pitch, 4, .3, 200);
    return {type, t, pitch, slat: N(f.slat, pitch * .65, .1, type === 'linear' ? 200 : pitch), depth: N(f.depth, Math.min(.5, t), 0, 30), dir: f.dir === 'h' ? 'h' : 'v',
      w: N(f.w, 60, 1, 2000), h: N(f.h, 120, 1, 2000), col: f.col, col2: f.col2, grain: N(f.grain, 0, 0, 1), sheen: N(f.sheen, .15, 0, 1), metal: f.metal ? 1 : 0,
      frames: Math.round(N(f.frames, 3, 1, 8)), seam: f.seam ? 1 : 0, vary: N(f.vary, .5, 0, 1), imgW: N(f.imgW, 50, 1, 1e5), imgH: N(f.imgH, 50, 1, 1e5), joint: N(f.joint, GROUT, .03, 3),
      img: typeof f.img === 'string' && /^data:image\//.test(f.img) ? f.img : null, oz: N(f.oz, 0, 0, 5000)};
  }
  /* pieces of [a, b] between seams every M cm, with a small gap at each seam */
  function seamSegs(a, b, M, gap) {
    if (!(M > 0) || M >= 1500) return [[a, b]];
    const out = []; let cur = a;
    for (let j = Math.floor(a / M) + 1; j * M < b; j++) { const s = j * M; if (s - gap / 2 > cur) out.push([cur, s - gap / 2]); cur = Math.max(cur, s + gap / 2); }
    if (b > cur) out.push([cur, b]);
    return out.filter(s => s[1] - s[0] > .3);
  }
  /* one face of a wall: a box for each rectangle, and the slats on it. budget: {left} slat pieces still allowed */
  function coverFace(pm, face, fin0, budget) {
    const fin = face.t > 0 && face.t < fin0.t ? Object.assign({}, fin0, {t: +face.t, depth: Math.min(fin0.depth, +face.t * .8)}) : fin0;   // on a door: no thicker than face.t
    const ox = +face.o.x, oy = +face.o.y, ux = +face.u.x, uy = +face.u.y, nx = +face.n.x, ny = +face.n.y;
    if (![ox, oy, ux, uy, nx, ny].every(isFinite)) return 0;
    const U3 = [ux, 0, uy], N3 = [nx, 0, ny], mU = [-ux, 0, -uy], UP = [0, 1, 0], DN = [0, -1, 0];
    const W = (u, z, d) => [ox + ux * u + nx * d, z, oy + uy * u + ny * d];
    const quad = (a, b, c, d, n, ta, tb, tc, td, k) => {
      pm.vert(a, n, ta, k, U3); pm.vert(b, n, tb, k, U3); pm.vert(c, n, tc, k, U3);
      pm.vert(a, n, ta, k, U3); pm.vert(c, n, tc, k, U3); pm.vert(d, n, td, k, U3);
    };
    const box = (u0, u1, z0, z1, d0, d1, kf, ks) => {
      if (!(u1 - u0 > .02 && z1 - z0 > .02 && d1 - d0 > .002)) return;
      quad(W(u0, z0, d1), W(u1, z0, d1), W(u1, z1, d1), W(u0, z1, d1), N3, [u0, z0], [u1, z0], [u1, z1], [u0, z1], kf);
      quad(W(u0, z0, d0), W(u0, z0, d1), W(u0, z1, d1), W(u0, z1, d0), mU, [u0, z0], [u0 + .01, z0], [u0 + .01, z1], [u0, z1], ks);
      quad(W(u1, z0, d1), W(u1, z0, d0), W(u1, z1, d0), W(u1, z1, d1), U3, [u1, z0], [u1 + .01, z0], [u1 + .01, z1], [u1, z1], ks);
      quad(W(u0, z1, d1), W(u1, z1, d1), W(u1, z1, d0), W(u0, z1, d0), UP, [u0, z1], [u1, z1], [u1, z1 + .01], [u0, z1 + .01], ks);
      if (z0 > .3) quad(W(u0, z0, d0), W(u1, z0, d0), W(u1, z0, d1), W(u0, z0, d1), DN, [u0, z0], [u1, z0], [u1, z0 + .01], [u0, z0 + .01], ks);
    };
    const rects = (face.rects || []).filter(r => Array.isArray(r) && r.length === 4 && r.every(isFinite) && r[1] - r[0] > .2 && r[3] - r[2] > .2);
    let n = 0;
    if (fin.type === 'graphic') {   // a wall graphic: just its face, where it stands off the wall (no edges, so a cut-out shape stays its own shape)
      const d = clamp(+face.t > 0 ? +face.t : .5, .05, 30);
      for (const [u0, u1, z0, z1] of rects) { quad(W(u0, z0, d), W(u1, z0, d), W(u1, z1, d), W(u0, z1, d), N3, [u0, z0], [u1, z0], [u1, z1], [u0, z1], 0); n++; }
      return n;
    }
    for (const [u0, u1, z0, z1] of rects) {
      if (fin.type !== 'slat') { box(u0, u1, z0, z1, 0, fin.t, 0, 2); n++; continue; }
      const D = Math.min(fin.depth, fin.t - .05), Tb = Math.max(.05, fin.t - D), p = fin.pitch, s = fin.slat, g = p - s, hz = fin.dir === 'h';
      const a0 = hz ? z0 : u0, a1 = hz ? z1 : u1, l0 = hz ? u0 : z0, l1 = hz ? u1 : z1;
      const segs = seamSegs(l0, l1, hz ? fin.w : fin.h, .4);
      const k0 = Math.floor((a0 - g / 2) / p), k1 = Math.ceil((a1 - g / 2) / p);
      const pieces = Math.max(0, k1 - k0) * segs.length;
      if (D < .05 || pieces > budget.left) { box(u0, u1, z0, z1, 0, fin.t, 4, 2); n++; if (D >= .05) budget.flat = true; continue; }   // too many to build: drawn flat
      budget.left -= pieces;
      box(u0, u1, z0, z1, 0, Tb, 1, 3); n++;
      for (let k = k0; k <= k1; k++) {
        const x0 = Math.max(a0, k * p + g / 2), x1 = Math.min(a1, k * p + g / 2 + s); if (x1 - x0 < .25) continue;
        for (const [b0, b1] of segs) { if (hz) box(b0, b1, x0, x1, Tb, fin.t, 0, 2); else box(x0, x1, b0, b1, Tb, fin.t, 0, 2); n++; }
      }
    }
    return n;
  }
  /* groups of faces by finish, ready to draw */
  function buildCovers(model, extra = [], extraDefs = null) {   // extra: faces of door leaves (each with the door's id) and of wall graphics (with the object's id, and their own finish in extraDefs)
    const defs = Object.assign({}, model.finishes && typeof model.finishes === 'object' ? model.finishes : {}, extraDefs || {}), groups = new Map(), budget = {left: SLAT_BUDGET};
    let skipped = 0;
    for (const face of [...(model.panels || []), ...extra]) {
      if (!face || !face.o || !face.u || !face.n || !defs[face.f]) { skipped++; continue; }
      let g = groups.get(face.f);
      if (!g) { g = {id: face.f, fin: panelFin(defs[face.f]), mesh: new PMesh(), doors: [], items: []}; groups.set(face.f, g); }
      const s0 = g.mesh.count;
      try { coverFace(g.mesh, face, g.fin, budget); } catch (e) { skipped++; }
      if (face.door && g.mesh.count > s0) g.doors.push({id: face.door, s0, s1: g.mesh.count});
      if (face.item && g.mesh.count > s0) g.items.push({id: face.item, s0, s1: g.mesh.count});
    }
    const out = [];
    for (const g of groups.values()) {
      if (!g.mesh.count) continue;
      const a = new Float32Array(g.mesh.v); let bad = 0; for (let i = 0; i < a.length; i++) if (!isFinite(a[i])) { a[i] = 0; bad++; }
      out.push({id: g.id, fin: g.fin, data: a, count: g.mesh.count, bad, doors: g.doors, items: g.items});
    }
    return {covers: out, skipped, flat: !!budget.flat};
  }
  /* the uniforms that describe one finish */
  function finUniforms(fin) {
    const T = PTYPES.indexOf(fin.type) + 1, c1 = hex(fin.col || 'c8a37a'), c2 = hex(fin.col2 || fin.col || '2b2622');
    return {T, c1: c1.slice(0, 3), c2: c2.slice(0, 3), G: [fin.pitch, fin.slat, fin.depth, fin.dir === 'h' ? 1 : 0], M: [fin.w, fin.h, fin.grain, fin.sheen],
      X: [fin.metal, fin.frames, fin.seam, fin.vary], IS: MOSAIC[fin.type] ? mosaicBlock(fin) : [fin.imgW, fin.imgH], ...(fin.type === 'graphic' ? {G: [fin.oz || 0, 0, 0, 0]} : {})};
  }
  const PANEL_VS = 'attribute vec3 aP;attribute vec3 aN;attribute vec2 aT;attribute float aK;attribute vec3 aU;uniform mat4 uM;' +
    'varying vec3 vW;varying vec3 vN;varying vec2 vT;varying float vK;varying vec3 vU;' +
    'void main(){vW=aP;vN=aN;vT=aT;vK=aK;vU=aU;gl_Position=uM*vec4(aP,1.0);}';
  /* kinds: 0 the face (or a slat's front), 1 felt between slats, 2 the sides of the face layer or a slat, 3 the felt's edges, 4 slats drawn flat */
  const PANEL_GLSL = [
    'varying vec3 vW;varying vec3 vN;varying vec2 vT;varying float vK;varying vec3 vU;',
    'uniform vec3 uL;uniform float uA;uniform vec3 uE;uniform float uPx;uniform float uTy;uniform vec3 uC1;uniform vec3 uC2;uniform float uOut;uniform float uFar;',
    'uniform vec4 uG;uniform vec4 uMd;uniform vec4 uX;uniform sampler2D uI;uniform vec2 uIS;uniform float uHT;uniform sampler2D uJ;uniform float uHJ;',
    '#ifdef HAVE_D',
    'float fw(float x){return fwidth(x);}',
    '#else',
    'float fw(float x){return uPx*distance(vW,uE);}',
    '#endif',
    'float h2(vec2 p){vec3 q=fract(vec3(p.xyx)*0.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}',
    'float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);return mix(mix(h2(i),h2(i+vec2(1.0,0.0)),f.x),mix(h2(i+vec2(0.0,1.0)),h2(i+vec2(1.0,1.0)),f.x),f.y);}',
    // wood: x across the board, y along it (cm), b which board, f how many cm a pixel covers
    'vec3 wood(vec3 c,float x,float y,float b,float f){',
    ' vec3 col=c*(1.0+(h2(vec2(b,1.7))-0.5)*0.2*uX.w);float g=uMd.z;if(g<0.01)return col;',
    ' float fade=smoothstep(0.12,0.9,f);',
    ' float w=vn(vec2(x*0.16+b*7.13,y*0.010+b*3.71))*3.4+vn(vec2(x*0.7+b,y*0.045))*0.6;',
    ' float r=fract(x*0.42+w+b*0.37);float band=smoothstep(0.0,0.12,r)*smoothstep(1.0,0.6,r);',
    ' float fib=vn(vec2(x*6.0+b*11.0,y*0.12));float knot=smoothstep(0.82,1.0,vn(vec2(x*0.35+b*5.0,y*0.03)));',
    ' float k=mix(1.0-0.24*(1.0-band)-0.07*fib-0.12*knot,0.9,fade);',
    ' float dk=1.0-k;return mix(col,col*(1.0-dk*vec3(0.88,1.0,1.18)),g);}',
    // how much key light reaches a point in a groove: dl and dr from the steps on its two sides; sl how far a step's shadow reaches
    'float gapLight(float dl,float dr,float sl){return 1.0-max(smoothstep(-0.1,0.1,-sl-dl),smoothstep(-0.1,0.1,sl-dr));}',
    // 1 in a groove of width g at the end of each period p, smoothed over f, its share far away
    'float groove(float xc,float p,float g,float f){float gc=p-g*0.5;float d=min(abs(xc-gc),xc+g*0.5);float m=1.0-smoothstep(g*0.5-f,g*0.5+f,d);return mix(m,g/p,smoothstep(p*0.2,p*0.5,f));}',
    // raised-panel moulding height at a point of a frame [r.x,r.z]x[r.y,r.w]
    'float wH(vec2 q,vec4 r){float d=min(min(q.x-r.x,r.z-q.x),min(q.y-r.y,r.w-q.y));',
    ' if(d<0.0)return 0.0;if(d<1.1)return 0.24*sin(3.1416*d/1.1);if(d<1.7)return 0.0;if(d<4.3)return mix(-0.14,0.16,(d-1.7)/2.6);return 0.16;}',
    'void main(){',
    ' vec3 Nf=normalize(vN),U=normalize(vU),V=vec3(0.0,1.0,0.0);bool hz=uG.w>0.5;vec3 A=hz?V:U;vec3 B=hz?U:V;',
    ' float u=vT.x,v=vT.y,x=hz?v:u,y=hz?u:v;',
    ' float p=max(uG.x,0.1),s=clamp(uG.y,0.0,p),D=uG.z,g=p-s,f=max(fw(x),1e-4),far=smoothstep(p*0.15,p*0.5,f);',
    ' vec3 c=uC1,n=Nf;float sh=1.0,ao=1.0,k=vK,t=uTy,spec=uMd.w;',
    ' float sl=D*dot(uL,A)/max(dot(uL,Nf),0.08);',
    ' if(t>16.5){',   // a wall graphic: its picture over the face once, bottom at uG.x; see-through parts let the wall show (premultiplied, so edges keep their colour)
    '  if(uHT>0.5){vec4 gp=texture2D(uI,vec2(u/uIS.x,1.0-(v-uG.x)/uIS.y));if(gp.a<0.5)discard;c=gp.rgb/gp.a;}else{c=uC1;}',
    ' }else if(k>1.5&&k<3.5){',   // edges of a panel or a slat
    '  if(t<1.5&&k<2.5){float xs=x-g*0.5,b=floor(xs/p);c=mix(wood(uC1,xs-b*p,y,b,f)*0.9,mix(uC1,uC2*0.62,g/p),smoothstep(p*0.3,p*0.8,max(fw(y),f)));}else if(t<1.5){c=uC2;}else{c=uC1*0.86;}',
    ' }else if(t<1.5&&k<0.5){',   // the front of a slat
    '  float xs=x-g*0.5,b=floor(xs/p),xc=xs-b*p;c=wood(uC1,xc,y,b,f);float e=min(xc,s-xc);c*=mix(0.84,1.0,smoothstep(0.0,0.09+f,e));',
    '  c=mix(c,mix(uC1,uC2*0.62,g/p),smoothstep(p*0.3,p*0.8,f));',
    ' }else if(t<1.5&&k<1.5){',   // felt between slats: darker deep in the gap, and in the slats' shadow
    '  float fz=1.0-smoothstep(0.05,0.4,f);c=uC2*(0.95+(vn(vec2(x,y)*7.0)*0.6+vn(vec2(x,y)*17.0)*0.4-0.5)*0.16*fz);float xs=x-g*0.5,b=floor(xs/p),xc=xs-b*p;',
    '  if(xc<s){ao=0.5;}else{float dl=xc-s,dr=p-xc;ao=mix(0.42,1.0,smoothstep(0.0,D*1.3+0.15,min(dl,dr)));sh=gapLight(dl,dr,sl);}',
    '  float fs=smoothstep(p*0.3,p*0.8,f);c=mix(c,mix(uC1,uC2*0.62,g/p),fs);ao=mix(ao,1.0,fs);sh=mix(sh,1.0,fs);',
    ' }else if(t<4.5||t>8.5&&t<9.5||k>3.5){',   // ribs: slats drawn flat, peel-and-stick slats, prints, boards, bamboo
    '  bool bam=t>8.5,prt=t>2.5&&t<3.5;float xs=k>3.5?x-g*0.5:x;float b=floor(xs/p),xc=xs-b*p;',
    '  float m=groove(xc,p,g,f);',
    '  vec3 face=wood(uC1,xc,y,b,f);',
    '  if(bam){',   // bamboo: strips of different tones, fibres, a node every so often
    '   face*=1.0+(h2(vec2(b,4.2))-0.5)*0.16+(vn(vec2(xc*7.0,y*0.035+b*9.0))-0.5)*0.1*(1.0-far);',
    '   float L=34.0+h2(vec2(b,2.0))*22.0,ny=mod(y+h2(vec2(b,3.0))*L,L),nd=abs(ny-L*0.5);',
    '   float node=1.0-smoothstep(0.3,0.75+fw(y),nd);face=mix(face,face*0.74+uC2*0.12,node*(1.0-far));',
    '   n=normalize(Nf-B*(nd<0.75?sign(ny-L*0.5)*0.35*node:0.0)*(1.0-far));',
    '  }',
    '  float dl=xc-s,dr=p-xc;float gao=mix(0.5,1.0,smoothstep(0.0,D*1.5+0.12,min(dl,dr)));',
    '  vec3 gc=k>3.5?uC2:uC2*(prt?mix(0.72,1.0,smoothstep(0.0,g*0.6,dl)):1.0);',
    '  c=mix(face,gc,m);',
    '  if(!prt){',
    '   float rb=bam?s*0.5:min(0.22,s*0.25),sp=0.0;',
    '   if(bam){if(xc<s)sp=D*3.1416/s*cos(3.1416*xc/s);}else{if(xc<rb)sp=D/rb;else if(xc>s-rb&&xc<s)sp=-D/rb;}',
    '   n=normalize(n-A*sp*(1.0-far));',
    '   ao=mix(1.0,gao,m);sh=mix(1.0,gapLight(dl,dr,sl),m);',
    '  }',
    ' }else if(t<5.5){',   // raised-panel wainscot, painted
    '  float mw=uMd.x,mh=uMd.y,nf=max(uX.y,1.0),mg=min(7.6,mw*0.08);float mx=mod(u,mw),my=v-floor(v/mh)*mh;',
    '  float fwd=(mw-(nf+1.0)*mg)/nf;float i=clamp(floor((mx-mg*0.5)/(fwd+mg)),0.0,nf-1.0);',
    '  vec4 r=vec4(mg+i*(fwd+mg),mg,mg+i*(fwd+mg)+fwd,mh-mg);vec2 q=vec2(mx,my);float e=0.06;',
    '  float hx=(wH(q+vec2(e,0.0),r)-wH(q-vec2(e,0.0),r))/(2.0*e),hy=(wH(q+vec2(0.0,e),r)-wH(q-vec2(0.0,e),r))/(2.0*e);',
    '  float fu=max(fw(u),1e-4),fa=smoothstep(0.4,1.6,fu);',
    '  n=normalize(Nf-(U*hx+V*hy)*(1.0-fa));float hh=wH(q,r);ao=mix(1.0,0.78,smoothstep(0.0,-0.12,hh)*(1.0-fa));',
    '  c=uC1*(0.985+0.03*vn(vec2(u,v)*3.0));',
    ' }else if(t<6.5){',   // geometric slats: diamonds in the middle, straight runs in the corners
    '  float mw=uMd.x,mh=uMd.y,R=mw*0.5;vec2 q=vec2(mod(u,mw)/mw*2.0-1.0,mod(v,mh)/mh*2.0-1.0);float dd=abs(q.x)+abs(q.y);',
    '  float lc,reg;vec2 gd;',
    '  if(dd<1.0){lc=dd*R*0.70711;gd=vec2(q.x<0.0?-1.0:1.0,q.y<0.0?-1.0:1.0)*0.70711;reg=1.0+(q.x<0.0?0.0:1.0)+(q.y<0.0?0.0:2.0);}',
    '  else if(q.x*q.y>0.0){lc=u;gd=vec2(1.0,0.0);reg=7.0;}else{lc=v;gd=vec2(0.0,1.0);reg=9.0;}',
    '  float f2=max(fw(lc),1e-4),b=floor(lc/p),xc=lc-b*p;float m=groove(xc,p,g,f2);',
    '  float be=abs(dd-1.0)*R*0.70711;m=max(m,(1.0-smoothstep(g*0.5-f2,g*0.5+f2,be))*(1.0-smoothstep(p*0.2,p*0.5,f2)));',
    '  float al=dot(vec2(u,v),vec2(-gd.y,gd.x));c=mix(wood(uC1,xc,al,b+reg*31.0,f2),uC2,m);',
    '  float rb=min(0.2,s*0.25),sp=xc<rb?D/rb:(xc>s-rb&&xc<s?-D/rb:0.0);vec3 G=U*gd.x+V*gd.y;',
    '  n=normalize(Nf-G*sp*(1.0-smoothstep(p*0.15,p*0.5,f2)));ao=mix(1.0,0.6,m);',
    ' }else if(t<7.5){',   // tiles of fine ridges, each tile split on a diagonal, the two halves running different ways
    '  float mw=uMd.x;vec2 tc=vec2(u,v)/mw,ti=floor(tc),q=tc-ti;float h1=h2(ti+vec2(3.1,7.7)),h3=h2(ti+vec2(9.2,1.3));',
    '  float dg=h1>0.5?(q.x+q.y-1.0):(q.x-q.y);float side=dg>0.0?1.0:0.0;',
    '  float ds=mod(floor(h3*4.0)+side*(1.0+floor(h2(ti+vec2(5.0,5.0))*3.0)),4.0);',
    '  vec2 gd=ds<0.5?vec2(1.0,0.0):ds<1.5?vec2(0.0,1.0):ds<2.5?vec2(0.70711,0.70711):vec2(0.70711,-0.70711);',
    '  float lc=dot(vec2(u,v),gd),f2=max(fw(lc),1e-4),b=floor(lc/p),xc=lc-b*p,m=groove(xc,p,g,f2),fa=smoothstep(p*0.06,p*0.3,f2);',
    '  float sp=xc<s?D*3.1416/s*cos(3.1416*xc/s):0.0;vec3 G=U*gd.x+V*gd.y;n=normalize(Nf-G*sp*(1.0-fa));',
    '  float be=min(min(q.x,1.0-q.x),min(q.y,1.0-q.y))*mw,bd=abs(dg)*mw*0.70711,ff=max(fw(u),1e-4);',
    '  float edge=max(1.0-smoothstep(0.12-ff,0.12+ff,be),1.0-smoothstep(0.1-ff,0.1+ff,bd))*(1.0-smoothstep(0.3,1.0,ff));',
    '  vec3 Lt=normalize(uL-Nf*dot(uL,Nf)+vec3(1e-4));float an=abs(dot(G,Lt));',
    '  c=mix(uC1*(0.84+0.34*an+(h1-0.5)*0.06),uC2,max(m*0.75,edge));ao=mix(1.0,0.6,max(m,edge));',
    ' }else if(t<8.5){',   // faceted 3D tiles: four-sided pyramids with the peak off centre, on a lattice turned 45 degrees
    '  float mw=uMd.x,cs=mw*0.35355;vec2 r=vec2(u+v,v-u)*0.70711/cs;vec2 ci=floor(r),q=r-ci;',
    '  vec2 key=vec2(mod(ci.x+ci.y,4.0),mod(ci.x-ci.y,4.0));vec2 ap=vec2(0.22,0.22)+vec2(h2(key+0.7),h2(key+5.3))*0.56;',
    '  vec4 rr=vec4(q.x/ap.x,(1.0-q.x)/(1.0-ap.x),q.y/ap.y,(1.0-q.y)/(1.0-ap.y));float m=min(min(rr.x,rr.y),min(rr.z,rr.w));',
    '  vec2 gr=m==rr.x?vec2(1.0/ap.x,0.0):m==rr.y?vec2(-1.0/(1.0-ap.x),0.0):m==rr.z?vec2(0.0,1.0/ap.y):vec2(0.0,-1.0/(1.0-ap.y));',
    '  gr*=D/cs;float hu=(gr.x-gr.y)*0.70711,hv=(gr.x+gr.y)*0.70711;float fu=max(fw(u),1e-4),fa=smoothstep(cs*0.12,cs*0.45,fu);',
    '  n=normalize(Nf-(U*hu+V*hv)*(1.0-fa));ao=mix(0.82+0.18*m,0.93,fa);c=uC1;',
    ' }else if(t>14.5){',   // mosaics: relief and colour from their maps, one repeat uIS cm
    '  vec2 rc=vec2(u/uIS.x,-v/uIS.y);',
    '  if(uHT>0.5){vec4 R=texture2D(uI,rc);vec2 g2=R.rg*2.0-1.0;float nz=sqrt(max(0.0,1.0-dot(g2,g2)));n=normalize(U*g2.x-V*g2.y+Nf*nz);ao=R.b;}',
    '  if(uHJ>0.5){vec4 Q=texture2D(uJ,rc);c=Q.rgb;spec*=mix(0.1,1.0,Q.a);}else{c=mix(uC2,uC1,0.9);}',
    ' }else if(t>11.5){',   // tiles with a drawn relief: slope, light and height from their map
    '  bool sw=t>13.5;vec2 rc=sw?vec2(u/uG.x,-v/(2.0*uG.y)):vec2(u/uMd.x,-v/uMd.y);',   // subway tiles repeat every tile and two rows
    '  if(uHT>0.5){vec4 R=texture2D(uI,rc);vec2 g2=R.rg*2.0-1.0;float nz=sqrt(max(0.0,1.0-dot(g2,g2)));',
    '   n=normalize(U*g2.x-V*g2.y+Nf*nz);ao=R.b;',
    '   if(sw){float gm=smoothstep(0.04,0.3,R.a);c=mix(uC2,uC1,gm);spec*=mix(0.08,1.0,gm);}else{c=uC1*(0.97+0.03*R.a);}',   // glossy tiles, matt grout
    '  }else{c=sw?mix(uC2,uC1,0.93):uC1;}',
    ' }else if(t>10.5){',   // loose boards: each row starts somewhere else, each board its own tone, a few warm ones
    '  float r=floor(x/p),xc=x-r*p,L=max(hz?uMd.x:uMd.y,1.0),yy=y+h2(vec2(r,9.1))*L,b=floor(yy/L),yc=yy-b*L,id=r*53.0+b;',
    '  vec3 tn=mix(uC1,uC2,h2(vec2(id,1.3)))*(0.82+0.32*h2(vec2(id,4.7)));float hk=h2(vec2(id,8.2));if(hk>0.83)tn=uC1*vec3(1.22,1.06,0.9);else if(hk>0.7)tn=mix(uC1,vec3(0.74,0.65,0.53),0.6);',
    '  vec3 face=wood(tn,xc,yy,id,f)*(1.0+(vn(vec2(xc*1.5,yy*0.06+id))-0.5)*0.2*(1.0-smoothstep(0.3,1.0,f)));',
    '  float fy=max(fw(y),1e-4),mj=groove(xc,p,g,f),ej=(1.0-smoothstep(g*0.5-fy,g*0.5+fy,min(yc,L-yc)))*(1.0-smoothstep(L*0.2,L*0.5,fy)),m=max(mj,ej);',
    '  c=mix(face,uC2*0.3,m);n=normalize(Nf+A*(h2(vec2(id,6.6))-0.5)*0.06*(1.0-far));',
    '  ao=mix(1.0,0.55,m);sh=mix(1.0,gapLight(xc-s,p-xc,sl),mj);',
    ' }else{',   // a picture, repeated at its real size
    '  c=uHT>0.5?texture2D(uI,vec2(u/uIS.x,1.0-v/uIS.y)).rgb:uC1;',
    ' }',
    ' if(uX.z>0.5&&t>1.5&&t<9.5&&k<0.5){',   // where one panel meets the next
    '  float fu=max(fw(u),1e-4),fv=max(fw(v),1e-4),du=abs(mod(u+uMd.x*0.5,uMd.x)-uMd.x*0.5),dv=abs(mod(v+uMd.y*0.5,uMd.y)-uMd.y*0.5);',
    '  float se=max((1.0-smoothstep(0.08-fu,0.08+fu,du))*step(0.5,v),(1.0-smoothstep(0.08-fv,0.08+fv,dv))*step(0.5,v))*(1.0-smoothstep(0.4,1.2,max(fu,fv)));',
    '  c*=1.0-0.3*se;',
    ' }',
    ' if(uOut>0.5){',   // for renders: colour (grooves and gaps darkened) with gloss, normal, distance
    '  if(uOut<1.5)gl_FragColor=vec4(c*ao*mix(1.0,sh,0.6),uX.x>0.5?1.0:spec*0.9);else if(uOut<2.5)gl_FragColor=vec4(n*0.5+0.5,1.0);else gl_FragColor=pk(length(vW-uE)/uFar);',
    '  return;',
    ' }',
    ' float d=max(dot(n,uL),0.0)*sh,fl=max(dot(n,vec3(-0.55,0.25,-0.8)),0.0);',
    ' float aof=1.0-0.14*(1.0-smoothstep(0.0,28.0,vW.y))*(1.0-abs(n.y));',
    ' float lit=min(1.0,0.57+0.32*d+0.07*fl+0.11*(0.5+0.5*n.y)+uA)*aof*ao;',
    ' vec3 Vd=normalize(uE-vW),H=normalize(uL+Vd);float nh=max(dot(n,H),0.0);',
    ' vec3 col;',
    ' if(uX.x>0.5){float fr=pow(1.0-max(dot(n,Vd),0.0),3.0);col=c*lit*0.9+c*(1.4*pow(nh,22.0)*sh+0.3*fr)+vec3(0.1)*pow(nh,60.0)*sh;}',
    ' else{col=c*lit+vec3(1.0)*pow(nh,mix(10.0,60.0,spec))*spec*0.28*sh*ao;}',
    ' gl_FragColor=vec4(col,1.0);',
    '}'].join('\n');
  const makePanelFS = deriv => (deriv ? '#extension GL_OES_standard_derivatives : enable\n#define HAVE_D 1\n' : '') +
    '#ifdef GL_FRAGMENT_PRECISION_HIGH\nprecision highp float;\n#else\nprecision mediump float;\n#endif\n' + PACK_GLSL + PANEL_GLSL;
  /* a texture from a picture, resampled to a power of two so it can repeat */
  function makeTexture(gl, img, aniso, alpha) {   // alpha: keep see-through parts (a wall graphic), premultiplied so they filter cleanly
    const S = alpha ? 1024 : Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height) > 700 ? 1024 : 512;
    const cv = document.createElement('canvas'); cv.width = S; cv.height = S; cv.getContext('2d').drawImage(img, 0, 0, S, S);
    const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
    if (alpha) { gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cv); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); }
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, cv);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.generateMipmap(gl.TEXTURE_2D);
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
    return tex;
  }
  /* the panel program and how to draw a group with it; shared by the viewer and the swatch maker */
  function panelProgram(gl, compile) {
    const deriv = !!gl.getExtension('OES_standard_derivatives');
    let fs;
    try { fs = compile(gl.FRAGMENT_SHADER, makePanelFS(deriv)); } catch (e) { if (!deriv) throw e; fs = compile(gl.FRAGMENT_SHADER, makePanelFS(false)); }
    const vs = compile(gl.VERTEX_SHADER, PANEL_VS), p = gl.createProgram();
    gl.attachShader(p, vs); gl.attachShader(p, fs); gl.linkProgram(p); gl.deleteShader(vs); gl.deleteShader(fs);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error('3D panel program failed: ' + gl.getProgramInfoLog(p));
    const U = n => gl.getUniformLocation(p, n), A = n => gl.getAttribLocation(p, n);
    return {p, attr: {P: A('aP'), N: A('aN'), T: A('aT'), K: A('aK'), U: A('aU')},
      u: {M: U('uM'), L: U('uL'), A: U('uA'), E: U('uE'), Px: U('uPx'), Ty: U('uTy'), C1: U('uC1'), C2: U('uC2'), G: U('uG'), Md: U('uMd'), X: U('uX'), I: U('uI'), IS: U('uIS'), HT: U('uHT'), J: U('uJ'), HJ: U('uHJ'), Out: U('uOut'), Far: U('uFar')},
      aniso: gl.getExtension('EXT_texture_filter_anisotropic') || gl.getExtension('WEBKIT_EXT_texture_filter_anisotropic')};
  }
  function drawCovers(gl, pp, list, view) {   // list: [{buf, count, fin, tex, tex2 (a mosaic's colours)}]
    gl.useProgram(pp.p);
    gl.uniformMatrix4fv(pp.u.M, false, view.mvp); gl.uniform3fv(pp.u.L, view.light); gl.uniform1f(pp.u.A, view.amb || 0);
    gl.uniform3fv(pp.u.E, view.eye); gl.uniform1f(pp.u.Px, view.px); gl.uniform1i(pp.u.I, 0); gl.uniform1i(pp.u.J, 1);
    gl.uniform1f(pp.u.Out, view.out || 0); gl.uniform1f(pp.u.Far, view.far || 1);   // out: what a render needs instead of the lit colour
    const a = pp.attr, on = [a.P, a.N, a.T, a.K, a.U].filter(l => l >= 0);
    for (const l of on) gl.enableVertexAttribArray(l);
    for (const g of list) {
      if (!g.buf || !g.count) continue;
      const q = finUniforms(g.fin);
      gl.bindBuffer(gl.ARRAY_BUFFER, g.buf);
      if (a.P >= 0) gl.vertexAttribPointer(a.P, 3, gl.FLOAT, false, 48, 0);
      if (a.N >= 0) gl.vertexAttribPointer(a.N, 3, gl.FLOAT, false, 48, 12);
      if (a.T >= 0) gl.vertexAttribPointer(a.T, 2, gl.FLOAT, false, 48, 24);
      if (a.K >= 0) gl.vertexAttribPointer(a.K, 1, gl.FLOAT, false, 48, 32);
      if (a.U >= 0) gl.vertexAttribPointer(a.U, 3, gl.FLOAT, false, 48, 36);
      gl.uniform1f(pp.u.Ty, q.T); gl.uniform3fv(pp.u.C1, q.c1); gl.uniform3fv(pp.u.C2, q.c2);
      gl.uniform4fv(pp.u.G, q.G); gl.uniform4fv(pp.u.Md, q.M); gl.uniform4fv(pp.u.X, q.X); gl.uniform2fv(pp.u.IS, q.IS);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, g.tex2 || null); gl.uniform1f(pp.u.HJ, g.tex2 ? 1 : 0);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, g.tex || null); gl.uniform1f(pp.u.HT, g.tex ? 1 : 0);
      gl.drawArrays(gl.TRIANGLES, 0, g.count);
    }
    for (const l of on) gl.disableVertexAttribArray(l);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, null); gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }
  /* pictures of finishes for the library: one small WebGL canvas, kept and reused */
  let sw = null;
  const SW_LIGHT = (() => { const v = [0.36, 0.56, 0.75], l = Math.hypot(...v); return v.map(x => x / l); })();
  function swatch(def, opt) {
    opt = opt || {};
    return new Promise((resolve, reject) => {
      try {
        const W = Math.round(opt.w || 240), H = Math.round(opt.h || 160);
        if (!sw || sw.gl.isContextLost()) {
          const cv = document.createElement('canvas'), gl = cv.getContext('webgl', {antialias: true, preserveDrawingBuffer: true, alpha: false}) || cv.getContext('experimental-webgl', {antialias: true, preserveDrawingBuffer: true, alpha: false});
          if (!gl) { reject(new Error('nowebgl')); return; }
          const compile = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
          sw = {cv, gl, pp: panelProgram(gl, compile), buf: gl.createBuffer(), texs: new Map()};
        }
        const {cv, gl, pp} = sw, fin = panelFin(def), wain = fin.type === 'wainscot';
        const span = opt.span || (wain ? fin.w * 1.08 : fin.type === 'image' ? clamp(fin.imgW * 1.5, 60, 300) : fin.type === 'planks' ? 140 : fin.type === 'lines' ? 110 : fin.type === 'diamond' ? 75 : fin.type === 'subway' ? 55 : 90);
        cv.width = W; cv.height = H;
        const vspan = span * H / W, cy = wain ? Math.max(fin.h / 2, vspan / 2) : vspan / 2 + 30;
        const pm = new PMesh(); coverFace(pm, {o: {x: -span / 2, y: 0}, u: {x: 1, y: 0}, n: {x: 0, y: 1}, rects: [[-span * .3, span * 1.3, 0, wain ? fin.h : cy + vspan]]}, fin, {left: 4000});
        gl.bindBuffer(gl.ARRAY_BUFFER, sw.buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(pm.v), gl.STATIC_DRAW);
        const draw = (tex, tex2) => {
          gl.viewport(0, 0, W, H); gl.clearColor(.93, .93, .91, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST);
          const eye = [-span * .3, cy + span * .2, span * 1.55], fov = 2 * Math.atan((vspan * .5) / (span * 1.55)) * .94;
          const mvp = mul(perspective(fov, W / H, 10, 2000), lookAt(eye, [0, cy, 0], [0, 1, 0]));
          drawCovers(gl, pp, [{buf: sw.buf, count: pm.count, fin, tex, tex2}], {mvp, light: SW_LIGHT, amb: .04, eye, px: 2 * Math.tan(fov / 2) / H});
          resolve(cv.toDataURL('image/jpeg', .9));
        };
        if (RELIEF[fin.type]) {
          const key = reliefKey(fin);
          let t = sw.texs.get(key); if (!t) { const m = reliefFor(fin); t = {r: reliefTexture(gl, m, pp.aniso), a: albedoTexture(gl, m, pp.aniso)}; sw.texs.set(key, t); }
          draw(t.r, t.a);
        } else if (fin.type === 'image' && fin.img) {
          const key = fin.img.length + ':' + fin.img.slice(-64), have = sw.texs.get(key);
          if (have) { draw(have); return; }
          const im = new Image(); im.onload = () => { try { const t = makeTexture(gl, im, pp.aniso); sw.texs.set(key, t); draw(t); } catch (e) { reject(e); } }; im.onerror = () => draw(null); im.src = fin.img;
        } else draw(null);
      } catch (e) { reject(e); }
    });
  }

  /* ---------- matrices (column-major, like WebGL expects) ---------- */
  function perspective(fovy, aspect, near, far) {
    const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
    return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0]);
  }
  function lookAt(e, t, up) {
    let zx = e[0] - t[0], zy = e[1] - t[1], zz = e[2] - t[2], l = Math.hypot(zx, zy, zz) || 1; zx /= l; zy /= l; zz /= l;
    let xx = up[1] * zz - up[2] * zy, xy = up[2] * zx - up[0] * zz, xz = up[0] * zy - up[1] * zx; l = Math.hypot(xx, xy, xz) || 1; xx /= l; xy /= l; xz /= l;
    const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
    return new Float32Array([xx, yx, zx, 0, xy, yy, zy, 0, xz, yz, zz, 0,
      -(xx * e[0] + xy * e[1] + xz * e[2]), -(yx * e[0] + yy * e[1] + yz * e[2]), -(zx * e[0] + zy * e[1] + zz * e[2]), 1]);
  }
  function mul(a, b) {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; }
    return o;
  }

  /* light: a key light from above, a weak fill from the other side so faces turned away still differ,
   * sky light on whatever faces up, and a little darkening low on upright faces, where they meet the floor */
  /* wall patterns: the pattern number rides in the length of a wall face's normal (1 + n); the fragment shader works out
   * where on the wall it is (along the wall, and up) and draws bricks, boards or tiles there. Lines are smoothed by how big
   * a pixel is, and fade to the average colour far away, so they don't shimmer. Without the GPU feature for that, walls are plain. */
  const PATTERNS = ['plain', 'brick', 'block', 'wood', 'shiplap', 'tiles', 'stripes'];
  const VS = 'attribute vec3 aP;attribute vec3 aN;attribute vec4 aC;uniform mat4 uM;varying vec3 vN;varying vec4 vC;varying vec3 vW;varying float vPat;' +
    'void main(){float l=length(aN);vPat=floor(l+0.5)-1.0;vN=aN/max(l,1e-4);vC=aC;vW=aP;gl_Position=uM*vec4(aP,1.0);}';
  /* furniture materials, numbered from 20 in the same normal-length channel: 20-22 wood with its grain along x, y or z,
   * 23 fabric, 24-26 brushed metal along x, y or z, 27 stone. They're solid textures worked out from where a point is,
   * so they need no texture coordinates; detail fades out as it gets smaller than a pixel. */
  const MAT_GLSL = 'float h3(vec3 p){p=fract(p*0.3183099+vec3(0.11,0.23,0.37));p*=17.0;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}' +
    'float vn(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.0-2.0*f);' +
    'return mix(mix(mix(h3(i),h3(i+vec3(1.0,0.0,0.0)),f.x),mix(h3(i+vec3(0.0,1.0,0.0)),h3(i+vec3(1.0,1.0,0.0)),f.x),f.y),' +
    'mix(mix(h3(i+vec3(0.0,0.0,1.0)),h3(i+vec3(1.0,0.0,1.0)),f.x),mix(h3(i+vec3(0.0,1.0,1.0)),h3(i+vec3(1.0,1.0,1.0)),f.x),f.y),f.z);}' +
    'vec3 gdir(float a,vec3 n){if(a>0.5&&a<1.5)return vec3(0.0,1.0,0.0);if(abs(n.y)<0.5)return normalize(vec3(-n.z,0.0,n.x));return a<0.5?vec3(1.0,0.0,0.0):vec3(0.0,0.0,1.0);}' +   // upright parts run up; otherwise along each side face, and along the part on its top
    'vec3 gq(vec3 p,vec3 g){vec3 u=abs(g.y)>0.9?vec3(1.0,0.0,0.0):vec3(0.0,1.0,0.0);vec3 a=normalize(cross(g,u));return vec3(dot(p,g),dot(p,a),dot(p,cross(g,a)));}' +
    'float wg(vec3 q,float px){' +   // wood: q.x runs along the grain
    'float w=vn(q*vec3(0.02,0.45,0.45))*1.6+vn(q*vec3(0.006,0.09,0.09))*4.0;' +
    'float r=fract(length(q.yz*vec2(0.6,1.0)+vec2(41.0,17.0))*0.42+w*0.45);' +   // growth rings, cut through and warped
    'float ring=smoothstep(0.0,0.18,r)*smoothstep(1.0,0.5,r);float fine=vn(q*vec3(0.05,2.6,2.6));' +
    'float tone=vn(q*vec3(0.004,0.03,0.03))-0.5;' +
    'return 1.0+(0.13*ring-0.075)*(1.0-smoothstep(1.2,4.0,px))+(0.07-0.12*fine)*(1.0-smoothstep(0.25,0.7,px))+0.08*tone;}' +
    'vec3 flr(vec3 c,float m,vec3 p,float px){vec2 t=p.xz;' +   // floors
    'if(m<9.5){vec2 q=m<8.5?t:t.yx;float r=floor(q.y/18.0),u=q.x+hsh(vec2(r,5.0))*120.0,b=floor(u/120.0);' +   // wood: boards 18 cm wide and 120 long, their ends staggered, each its own shade
    'float fu=fwidth(u),fv=fwidth(q.y),far=smoothstep(1.5,5.0,max(fu,fv));' +
    'float sm=max(lns(q.y,18.0,0.35,fv),lns(u,120.0,0.35,fu));float k=(hsh(vec2(r,b))-0.5)*0.2*(1.0-0.5*far);' +
    'vec3 g=c*wg(vec3(u,p.y+hsh(vec2(b,r+3.0))*60.0,q.y-r*18.0+hsh(vec2(r,b+7.0))*40.0),px)*(1.0+k);return mix(g,c*0.5,sm);}' +
    'if(m<10.5){float s=vn(p*1.6)-0.5,s2=vn(p*0.3)-0.5,s3=vn(p*0.04)-0.5;' +   // carpet: a pile, and a soft mottle
    'return c*(1.0+0.16*s*(1.0-smoothstep(0.15,0.5,px))+0.07*s2*(1.0-smoothstep(0.8,2.0,px))+0.05*s3);}' +
    'if(m<11.5){float fx=fwidth(t.x),fz=fwidth(t.y);float g=max(lns(t.x,30.0,0.5,fx),lns(t.y,30.0,0.5,fz));' +   // tiles: 30 cm, with grout lines
    'float k=(hsh(floor(t/30.0))-0.5)*0.05+0.02*(vn(p*0.04)-0.5);float lum=dot(c,vec3(0.3,0.59,0.11));' +
    'return mix(c*(1.0+k),lum>0.6?c*0.78:mix(c,vec3(0.82),0.45),g);}' +
    'vec3 r=vec3(p.x*0.8+p.z*0.6,p.y,p.z*0.8-p.x*0.6);' +   // concrete: soft clouds, fine flecks and saw-cut joints every 3 m (the noise turned off the grid)
    'float s=vn(r*0.012)-0.5,s1=vn(r*0.045+vec3(3.1))-0.5,s2=vn(r*0.9)-0.5,sp=smoothstep(0.8,0.86,vn(r*2.3+vec3(7.0))),fd=1.0-smoothstep(0.3,0.8,px);' +
    'float j=max(lns(t.x,300.0,0.6,fwidth(t.x)),lns(t.y,300.0,0.6,fwidth(t.y)));' +
    'return mix(c*(1.0+0.08*s+0.03*s1+0.03*s2*fd-0.06*sp*fd),c*0.7,j);}' +
    'vec3 mat(vec3 c,vec3 n){float m=vPat-20.0;vec3 p=vW;float px=length(fwidth(p));' +
    'if(m>7.5)return flr(c,m,p,px);' +
    'if(m<2.5)return c*wg(gq(p,gdir(m,n)),px);' +
    'if(m<3.5){vec3 a=abs(n);vec2 t=a.x>a.y&&a.x>a.z?p.yz:a.y>a.z?p.xz:p.xy;' +   // fabric: a fine weave, a soft mottle
    'float wv=sin(t.x*5.5)*sin(t.y*5.5);float mt=vn(p*0.3)-0.5;float sl=vn(vec3(t*1.4,0.0))-0.5;' +
    'return c*(1.0+0.05*wv*(1.0-smoothstep(0.12,0.35,px))+0.05*sl*(1.0-smoothstep(0.4,1.0,px))+0.045*mt);}' +
    'if(m<6.5){vec3 q=gq(p,gdir(m-4.0,n));' +   // brushed metal: streaks along the part
    'float s=vn(q*vec3(0.03,3.2,3.2))-0.5,s2=vn(q*vec3(0.01,0.6,0.6))-0.5;return c*(1.0+0.085*s*(1.0-smoothstep(0.15,0.45,px))+0.05*s2);}' +
    'float s=vn(p*0.45)-0.5,sp=smoothstep(0.78,0.84,vn(p*1.9+vec3(3.0)));' +   // stone: a cloudy grain and dark flecks
    'return c*(1.0+0.09*s-0.12*sp*(1.0-smoothstep(0.3,0.8,px)));}';
  const PAT_GLSL = 'float hsh(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}' +
    'float lns(float x,float per,float wid,float fw){float d=abs(fract(x/per+0.5)-0.5)*per;float m=1.0-smoothstep(wid*0.5-fw,wid*0.5+fw,d);return mix(m,wid/per,smoothstep(per*0.18,per*0.45,fw));}' +
    MAT_GLSL +
    'vec3 finish(vec3 c,vec3 n){if(vPat>19.5)return mat(c,n);if(vPat<0.5||abs(n.y)>0.5)return c;vec2 t=normalize(vec2(-n.z,n.x));float u=dot(vW.xz,t),v=vW.y;' +
    'float fu=fwidth(u),fv=fwidth(v),far=smoothstep(1.5,5.0,max(fu,fv));' +
    'float lum=dot(c,vec3(0.3,0.59,0.11));' +   // light colours get darker joints
    'if(vPat<1.5){float r=floor(v/7.5),x=u+mod(r,2.0)*11.5;float m=max(lns(v,7.5,1.0,fv),lns(x,23.0,1.0,fu));float k=(hsh(vec2(r,floor(x/23.0)))-0.5)*0.16*(1.0-far);return mix(c*(1.0+k),lum>0.68?c*0.8:mix(c,vec3(0.86,0.85,0.82),0.6),m);}' +
    'if(vPat<2.5){float r=floor(v/20.0),x=u+mod(r,2.0)*20.0;float m=max(lns(v,20.0,1.0,fv),lns(x,40.0,1.0,fu));float k=(hsh(vec2(r,floor(x/40.0)))-0.5)*0.08*(1.0-far);return mix(c*(1.0+k),c*0.8,m);}' +
    'if(vPat<3.5){float b=floor(u/14.0);float k=(hsh(vec2(b,3.0))-0.5)*0.16*(1.0-far);return mix(c*(1.0+k),c*0.62,lns(u,14.0,0.5,fu));}' +
    'if(vPat<4.5){float b=floor(v/15.0);float k=(hsh(vec2(b,7.0))-0.5)*0.08*(1.0-far);return mix(c*(1.0+k),c*0.62,lns(v,15.0,0.7,fv));}' +
    'if(vPat<5.5){float m=max(lns(u,15.0,0.5,fu),lns(v,15.0,0.5,fv));return mix(c,lum>0.68?c*0.8:mix(c,vec3(0.95),0.7),m);}' +
    'float s=smoothstep(-fu,fu,abs(fract(u/20.0)-0.5)*20.0-5.0);return mix(c,c*0.9,mix(s,0.5,far));}';
  const PACK_GLSL = 'vec4 pk(float v){v=clamp(v,0.0,0.999999);vec4 e=fract(v*vec4(1.0,255.0,65025.0,16581375.0));e-=e.yzww*vec4(1.0/255.0,1.0/255.0,1.0/255.0,0.0);return e;}';   // a distance in four bytes
  const makeFS = pat => (pat ? '#extension GL_OES_standard_derivatives : enable\n' : '') +
    '#ifdef GL_FRAGMENT_PRECISION_HIGH\nprecision highp float;\n#else\nprecision mediump float;\n#endif\n' +
    'varying vec3 vN;varying vec4 vC;varying vec3 vW;varying float vPat;uniform vec3 uL;uniform float uFlat;uniform float uA;uniform float uOut;uniform vec3 uE;uniform float uFar;uniform vec3 uGr;' +
    (pat ? PAT_GLSL : 'vec3 finish(vec3 c,vec3 n){return c;}') + PACK_GLSL +
    'void main(){vec3 n=normalize(vN);' +
    'if(uOut>0.5){if(uOut<1.5)gl_FragColor=vec4(vW.y<0.3&&n.y>0.9?uGr:finish(vC.rgb,n),0.0);else if(uOut<2.5)gl_FragColor=vec4(n*0.5+0.5,1.0);' +   // for renders: colour, normal, distance, glass
    'else if(uOut<3.5)gl_FragColor=pk(length(vW-uE)/uFar);else gl_FragColor=vec4(n*0.5+0.5,vC.a);return;}' +
    'float d=max(dot(n,uL),0.0);float f=max(dot(n,vec3(-0.55,0.25,-0.8)),0.0);' +
    'float ao=1.0-0.14*(1.0-smoothstep(0.0,28.0,vW.y))*(1.0-abs(n.y));' +
    'float lit=min(1.0,0.57+0.32*d+0.07*f+0.11*(0.5+0.5*n.y)+uA)*ao;gl_FragColor=vec4(finish(vC.rgb,n)*mix(lit,1.0,uFlat),vC.a);}';
  const LIGHT = (() => { const v = [0.38, 0.86, 0.34], l = Math.hypot(...v); return v.map(x => x / l); })();
  const FOV = 45 * Math.PI / 180;
  const FONT = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';

  /* ---------- photo-like renders ----------
   * The live view draws what each pixel shows (its colour, which way it faces, how far away it is, and any window glass in
   * front of it) into buffers off screen; these workers then trace rays from each of those points to find the light that
   * reaches it: the sun and the sky, through windows too, light bouncing off walls, floors and furniture, reflections in
   * glossy surfaces, and room lights in the evening and at night. Each pass adds one more sample per pixel, so the picture
   * gets cleaner the longer it runs. renderWorker is turned into a worker script as text, so it uses nothing from outside
   * itself. Units are cm; y is up. */
  function renderWorker(self) {
    let S = null;
    const PI = Math.PI, EPS = .35;
    /* ----- the scene: a bounding volume hierarchy over its triangles ----- */
    function build(m) {
      const src = m.pos, N = src.length / 9 | 0, alb = m.alb;
      const lo = new Float32Array(N * 3), hi = new Float32Array(N * 3), cen = new Float32Array(N * 3), ids = new Uint32Array(N);
      for (let i = 0; i < N; i++) {
        ids[i] = i;
        for (let a = 0; a < 3; a++) {
          const x = src[i * 9 + a], y = src[i * 9 + 3 + a], z = src[i * 9 + 6 + a], l = Math.min(x, y, z), h = Math.max(x, y, z);
          lo[i * 3 + a] = l; hi[i * 3 + a] = h; cen[i * 3 + a] = (l + h) / 2;
        }
      }
      const cap = Math.max(1, 2 * N), nb = new Float32Array(cap * 6), nl = new Int32Array(cap), nc = new Int32Array(cap);   // per node: box; right child or first triangle; -1 (inside) or how many triangles
      let nodes = 1;
      const BINS = 12, bn = new Int32Array(BINS), bb = new Float32Array(BINS * 6), la = new Float32Array(BINS), ra = new Float32Array(BINS), lc = new Int32Array(BINS), rc = new Int32Array(BINS);
      const area = (x0, y0, z0, x1, y1, z1) => { const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0; return dx < 0 ? 0 : 2 * (dx * dy + dy * dz + dz * dx); };
      function split(s, e, node, depth) {
        let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
        let cx0 = Infinity, cy0 = Infinity, cz0 = Infinity, cx1 = -Infinity, cy1 = -Infinity, cz1 = -Infinity;
        for (let k = s; k < e; k++) {
          const i = ids[k] * 3;
          if (lo[i] < x0) x0 = lo[i]; if (lo[i + 1] < y0) y0 = lo[i + 1]; if (lo[i + 2] < z0) z0 = lo[i + 2];
          if (hi[i] > x1) x1 = hi[i]; if (hi[i + 1] > y1) y1 = hi[i + 1]; if (hi[i + 2] > z1) z1 = hi[i + 2];
          if (cen[i] < cx0) cx0 = cen[i]; if (cen[i + 1] < cy0) cy0 = cen[i + 1]; if (cen[i + 2] < cz0) cz0 = cen[i + 2];
          if (cen[i] > cx1) cx1 = cen[i]; if (cen[i + 1] > cy1) cy1 = cen[i + 1]; if (cen[i + 2] > cz1) cz1 = cen[i + 2];
        }
        const o = node * 6; nb[o] = x0; nb[o + 1] = y0; nb[o + 2] = z0; nb[o + 3] = x1; nb[o + 4] = y1; nb[o + 5] = z1;
        const n = e - s;
        if (n <= 4 || depth > 60) { nl[node] = s; nc[node] = n; return; }
        const ex = cx1 - cx0, ey = cy1 - cy0, ez = cz1 - cz0, ax = ex >= ey && ex >= ez ? 0 : ey >= ez ? 1 : 2, c0 = [cx0, cy0, cz0][ax], ext = [ex, ey, ez][ax];
        if (!(ext > 1e-6)) { nl[node] = s; nc[node] = n; return; }   // all in one spot
        bn.fill(0); for (let b = 0; b < BINS; b++) { bb[b * 6] = bb[b * 6 + 1] = bb[b * 6 + 2] = Infinity; bb[b * 6 + 3] = bb[b * 6 + 4] = bb[b * 6 + 5] = -Infinity; }
        const k = BINS / ext;
        for (let q = s; q < e; q++) {
          const i = ids[q] * 3, b = Math.min(BINS - 1, (cen[i + ax] - c0) * k | 0), p = b * 6; bn[b]++;
          if (lo[i] < bb[p]) bb[p] = lo[i]; if (lo[i + 1] < bb[p + 1]) bb[p + 1] = lo[i + 1]; if (lo[i + 2] < bb[p + 2]) bb[p + 2] = lo[i + 2];
          if (hi[i] > bb[p + 3]) bb[p + 3] = hi[i]; if (hi[i + 1] > bb[p + 4]) bb[p + 4] = hi[i + 1]; if (hi[i + 2] > bb[p + 5]) bb[p + 5] = hi[i + 2];
        }
        let a0 = Infinity, a1 = Infinity, a2 = Infinity, a3 = -Infinity, a4 = -Infinity, a5 = -Infinity, cnt = 0;   // sweep from the left, then the right
        for (let b = 0; b < BINS - 1; b++) {
          const p = b * 6; cnt += bn[b];
          if (bn[b]) { a0 = Math.min(a0, bb[p]); a1 = Math.min(a1, bb[p + 1]); a2 = Math.min(a2, bb[p + 2]); a3 = Math.max(a3, bb[p + 3]); a4 = Math.max(a4, bb[p + 4]); a5 = Math.max(a5, bb[p + 5]); }
          la[b] = cnt ? area(a0, a1, a2, a3, a4, a5) : 0; lc[b] = cnt;
        }
        a0 = a1 = a2 = Infinity; a3 = a4 = a5 = -Infinity; cnt = 0;
        for (let b = BINS - 1; b > 0; b--) {
          const p = b * 6; cnt += bn[b];
          if (bn[b]) { a0 = Math.min(a0, bb[p]); a1 = Math.min(a1, bb[p + 1]); a2 = Math.min(a2, bb[p + 2]); a3 = Math.max(a3, bb[p + 3]); a4 = Math.max(a4, bb[p + 4]); a5 = Math.max(a5, bb[p + 5]); }
          ra[b - 1] = cnt ? area(a0, a1, a2, a3, a4, a5) : 0; rc[b - 1] = cnt;
        }
        let best = -1, bc = Infinity;
        for (let b = 0; b < BINS - 1; b++) { if (!lc[b] || !rc[b]) continue; const c = la[b] * lc[b] + ra[b] * rc[b]; if (c < bc) { bc = c; best = b; } }
        let mid;
        if (best < 0 || (n <= 12 && bc >= area(x0, y0, z0, x1, y1, z1) * n)) {
          if (n <= 12) { nl[node] = s; nc[node] = n; return; }
          const sub = Array.from(ids.subarray(s, e)).sort((p, q) => cen[p * 3 + ax] - cen[q * 3 + ax]); ids.set(sub, s); mid = (s + e) >> 1;   // fall back to halving
        } else {
          let i = s, j = e - 1;
          while (i <= j) { const b = Math.min(BINS - 1, (cen[ids[i] * 3 + ax] - c0) * k | 0); if (b <= best) i++; else { const t = ids[i]; ids[i] = ids[j]; ids[j] = t; j--; } }
          mid = i; if (mid === s || mid === e) mid = (s + e) >> 1;
        }
        const L = nodes++; split(s, mid, L, depth + 1);
        const R = nodes++; split(mid, e, R, depth + 1);
        nl[node] = R; nc[node] = -1;
      }
      if (N) split(0, N, 0, 0); else { nl[0] = 0; nc[0] = 0; nb.fill(0, 0, 6); }
      const tv = new Float32Array(N * 9), tn = new Float32Array(N * 3), ta = new Float32Array(N * 3);   // in tree order: a corner and two edges; the face's normal; its colour
      for (let k = 0; k < N; k++) {
        const i = ids[k], s0 = i * 9, d = k * 9;
        const ax = src[s0], ay = src[s0 + 1], az = src[s0 + 2], e1x = src[s0 + 3] - ax, e1y = src[s0 + 4] - ay, e1z = src[s0 + 5] - az, e2x = src[s0 + 6] - ax, e2y = src[s0 + 7] - ay, e2z = src[s0 + 8] - az;
        tv[d] = ax; tv[d + 1] = ay; tv[d + 2] = az; tv[d + 3] = e1x; tv[d + 4] = e1y; tv[d + 5] = e1z; tv[d + 6] = e2x; tv[d + 7] = e2y; tv[d + 8] = e2z;
        let nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x; const l = Math.hypot(nx, ny, nz) || 1;
        tn[k * 3] = nx / l; tn[k * 3 + 1] = ny / l; tn[k * 3 + 2] = nz / l;
        ta[k * 3] = alb[i * 3]; ta[k * 3 + 1] = alb[i * 3 + 1]; ta[k * 3 + 2] = alb[i * 3 + 2];
      }
      // room lights, found through a coarse grid
      const L = m.lights || new Float32Array(0), nL = L.length / 8 | 0, CELL = 500, grid = new Map();
      for (let j = 0; j < nL; j++) {
        const gx = Math.floor(L[j * 8] / CELL), gz = Math.floor(L[j * 8 + 2] / CELL);
        for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) { const key = (gx + a) + ',' + (gz + b); if (!grid.has(key)) grid.set(key, []); grid.get(key).push(j); }
      }
      // window openings, for sampling the daylight that comes in through them (16 per triangle: corner, two edges, normal, area, middle)
      const PS = m.portals || new Float32Array(0), nP = PS.length / 9 | 0, P = new Float32Array(nP * 16), pgrid = new Map();
      for (let j = 0; j < nP; j++) {
        const s = j * 9, o = j * 16, e1 = [PS[s + 3] - PS[s], PS[s + 4] - PS[s + 1], PS[s + 5] - PS[s + 2]], e2 = [PS[s + 6] - PS[s], PS[s + 7] - PS[s + 1], PS[s + 8] - PS[s + 2]];
        const cx = e1[1] * e2[2] - e1[2] * e2[1], cy = e1[2] * e2[0] - e1[0] * e2[2], cz = e1[0] * e2[1] - e1[1] * e2[0], l = Math.hypot(cx, cy, cz);
        P[o] = PS[s]; P[o + 1] = PS[s + 1]; P[o + 2] = PS[s + 2]; P[o + 3] = e1[0]; P[o + 4] = e1[1]; P[o + 5] = e1[2]; P[o + 6] = e2[0]; P[o + 7] = e2[1]; P[o + 8] = e2[2];
        P[o + 9] = l ? cx / l : 0; P[o + 10] = l ? cy / l : 0; P[o + 11] = l ? cz / l : 0; P[o + 12] = l / 2;
        P[o + 13] = PS[s] + (e1[0] + e2[0]) / 3; P[o + 14] = PS[s + 1] + (e1[1] + e2[1]) / 3; P[o + 15] = PS[s + 2] + (e1[2] + e2[2]) / 3;
        if (!(l > 1e-6)) continue;
        const gx = Math.floor(P[o + 13] / CELL), gz = Math.floor(P[o + 15] / CELL);
        for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) { const key = (gx + a) + ',' + (gz + b); if (!pgrid.has(key)) pgrid.set(key, []); const g = pgrid.get(key); if (g.length < PMAX) g.push(j); }
      }
      return {N, nb, nl, nc, tv, tn, ta, L, nL, grid, CELL, P, nP, pgrid, sky: m.sky, nodes};
    }

    /* ----- rays ----- */
    const ST = new Int32Array(256), STT = new Float64Array(256);
    let hitI = -1;
    function slab(o, ox, oy, oz, ix, iy, iz, tmax) {
      const nb = S.nb;
      let t0 = (nb[o] - ox) * ix, t1 = (nb[o + 3] - ox) * ix; if (t0 > t1) { const t = t0; t0 = t1; t1 = t; }
      let u0 = (nb[o + 1] - oy) * iy, u1 = (nb[o + 4] - oy) * iy; if (u0 > u1) { const t = u0; u0 = u1; u1 = t; }
      if (u0 > t0) t0 = u0; if (u1 < t1) t1 = u1;
      let v0 = (nb[o + 2] - oz) * iz, v1 = (nb[o + 5] - oz) * iz; if (v0 > v1) { const t = v0; v0 = v1; v1 = t; }
      if (v0 > t0) t0 = v0; if (v1 < t1) t1 = v1;
      if (t1 < t0 || t1 < 0 || t0 > tmax) return Infinity;
      return t0 > 0 ? t0 : 0;
    }
    /* the nearest triangle along a ray within tmax: its distance (Infinity if none), and its number in hitI; with any set,
     * stop at the first one (for shadows) */
    function trace(ox, oy, oz, dx, dy, dz, tmax, any) {
      const {nl, nc, tv} = S;
      if (!S.N) { hitI = -1; return Infinity; }
      if (Math.abs(dx) < 1e-9) dx = 1e-9; if (Math.abs(dy) < 1e-9) dy = 1e-9; if (Math.abs(dz) < 1e-9) dz = 1e-9;
      const ix = 1 / dx, iy = 1 / dy, iz = 1 / dz;
      let best = tmax, node = 0, sp = 0; hitI = -1;
      if (slab(0, ox, oy, oz, ix, iy, iz, best) === Infinity) return Infinity;
      for (;;) {
        const c = nc[node];
        if (c >= 0) {
          for (let k = nl[node], ke = k + c; k < ke; k++) {
            const o = k * 9, e1x = tv[o + 3], e1y = tv[o + 4], e1z = tv[o + 5], e2x = tv[o + 6], e2y = tv[o + 7], e2z = tv[o + 8];
            const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x, det = e1x * px + e1y * py + e1z * pz;
            if (det > -1e-12 && det < 1e-12) continue;
            const inv = 1 / det, sx = ox - tv[o], sy = oy - tv[o + 1], sz = oz - tv[o + 2], u = (sx * px + sy * py + sz * pz) * inv;
            if (u < 0 || u > 1) continue;
            const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x, v = (dx * qx + dy * qy + dz * qz) * inv;
            if (v < 0 || u + v > 1) continue;
            const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
            if (t > 1e-3 && t < best) { best = t; hitI = k; if (any) return t; }
          }
        } else {
          let a = node + 1, b = nl[node], ta = slab(a * 6, ox, oy, oz, ix, iy, iz, best), tb = slab(b * 6, ox, oy, oz, ix, iy, iz, best);
          if (ta > tb) { const t = a; a = b; b = t; const u = ta; ta = tb; tb = u; }
          if (ta !== Infinity) { if (tb !== Infinity) { ST[sp] = b; STT[sp++] = tb; } node = a; continue; }
        }
        for (;;) { if (!sp) return hitI < 0 ? Infinity : best; sp--; if (STT[sp] < best) { node = ST[sp]; break; } }
      }
    }
    const blocked = (ox, oy, oz, dx, dy, dz, d) => trace(ox, oy, oz, dx, dy, dz, d, true) !== Infinity;

    /* ----- light ----- */
    let seed = 1;
    const rnd = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) / 4294967296; };
    let Ox = 0, Oy = 0, Oz = 0;   // results of the functions below
    function around(nx, ny, nz, x, y, z) {   // (x, y, z) in a frame whose z is the normal
      const sg = nz >= 0 ? 1 : -1, a = -1 / (sg + nz), b = nx * ny * a;
      Ox = (1 + sg * nx * nx * a) * x + b * y + nx * z; Oy = sg * b * x + (sg + ny * ny * a) * y + ny * z; Oz = -sg * nx * x - ny * y + nz * z;
    }
    function cosine(nx, ny, nz) { const r1 = rnd(), r2 = rnd(), f = 2 * PI * r1, r = Math.sqrt(r2); around(nx, ny, nz, Math.cos(f) * r, Math.sin(f) * r, Math.sqrt(1 - r2)); }
    function skyAt(dx, dy, dz, disk) {   // light from the sky (or the ground below the horizon) along a direction
      const k = S.sky;
      if (dy < 0) { Ox = k.gr; Oy = k.gg; Oz = k.gb; return; }
      const t = Math.pow(dy, .45), sd = dx * k.sx + dy * k.sy + dz * k.sz, glow = k.on && sd > 0 ? Math.pow(sd, 10) * .5 + Math.pow(sd, 120) * 2 : 0;
      Ox = k.hr + (k.zr - k.hr) * t + glow * k.cr * .1; Oy = k.hg + (k.zg - k.hg) * t + glow * k.cg * .1; Oz = k.hb + (k.zb - k.hb) * t + glow * k.cb * .1;
      if (disk && k.on && sd > k.cosDisk) { Ox += k.cr * k.diskL; Oy += k.cg * k.diskL; Oz += k.cb * k.diskL; }
    }
    function direct(px, py, pz, nx, ny, nz, sunOnly) {   // light arriving straight from the sun and the room lights: irradiance
      const k = S.sky; let er = 0, eg = 0, eb = 0;
      const ox = px + nx * EPS, oy = py + ny * EPS, oz = pz + nz * EPS;
      if (k.on) {
        const c = nx * k.sx + ny * k.sy + nz * k.sz;
        if (c > 0) {
          const r1 = rnd(), r2 = rnd(), f = 2 * PI * r1, r = Math.sqrt(r2) * k.tanDisk;   // a point on the sun's disk, for soft edges
          around(k.sx, k.sy, k.sz, Math.cos(f) * r, Math.sin(f) * r, 1);
          const l = Math.hypot(Ox, Oy, Oz), dx = Ox / l, dy = Oy / l, dz = Oz / l;
          if (!blocked(ox, oy, oz, dx, dy, dz, 1e7)) { er += k.cr * c; eg += k.cg * c; eb += k.cb * c; }
        }
      }
      if (S.nL && !sunOnly) {   // one room light, picked by how much it could add here
        const list = S.grid.get(Math.floor(px / S.CELL) + ',' + Math.floor(pz / S.CELL));
        if (list) {
          const L = S.L; let sum = 0; const w = WL; let m = 0;
          for (let q = 0; q < list.length && m < 64; q++) {
            const j = list[q] * 8, dx = L[j] - px, dy = L[j + 1] - py, dz = L[j + 2] - pz, d2 = dx * dx + dy * dy + dz * dz;
            const v = (L[j + 3] + L[j + 4] + L[j + 5]) / Math.max(d2, 2500) * (dx * nx + dy * ny + dz * nz > -20 ? 1 : 0);
            w[m] = v; WJ[m++] = list[q]; sum += v;
          }
          if (sum > 0) {
            let x = rnd() * sum, q = 0; while (q < m - 1 && x > w[q]) { x -= w[q]; q++; }
            const j = WJ[q] * 8, pdf = w[q] / sum, rad = L[j + 6];
            const u1 = rnd() * 2 - 1, u2 = rnd() * 2 * PI, s = Math.sqrt(1 - u1 * u1);   // a point on the lamp
            const lx = L[j] + rad * s * Math.cos(u2) - px, ly = L[j + 1] + rad * u1 - py, lz = L[j + 2] + rad * s * Math.sin(u2) - pz, d2 = lx * lx + ly * ly + lz * lz, d = Math.sqrt(d2);
            const c = (lx * nx + ly * ny + lz * nz) / d;
            if (c > 0 && d > 1 && !blocked(ox, oy, oz, lx / d, ly / d, lz / d, d - 1)) {
              const f = c / Math.max(d2, 400) / pdf; er += L[j + 3] * f; eg += L[j + 4] * f; eb += L[j + 5] * f;
            }
          }
        }
      }
      if (S.nP && k.portals && !sunOnly) {   // the sky through one window, picked by how big it looks from here
        const list = S.pgrid.get(Math.floor(px / S.CELL) + ',' + Math.floor(pz / S.CELL));
        if (list) {
          const P = S.P; let sum = 0;
          for (let q = 0; q < list.length; q++) {   // every listed window can be picked, so the light through it is never counted twice (see incoming)
            const j = list[q] * 16, dx = P[j + 13] - px, dy = P[j + 14] - py, dz = P[j + 15] - pz, d2 = dx * dx + dy * dy + dz * dz, d = Math.sqrt(d2) || 1;
            const v = P[j + 12] / Math.max(d2, 2500) * (Math.max(0, (dx * nx + dy * ny + dz * nz) / d) + .05) * (Math.abs(dx * P[j + 9] + dy * P[j + 10] + dz * P[j + 11]) / d + .05);
            PW[q] = v; sum += v;
          }
          if (sum > 0) {
            let x = rnd() * sum, q = 0; while (q < list.length - 1 && x > PW[q]) { x -= PW[q]; q++; }
            const j = list[q] * 16, pdf = PW[q] / sum, r1 = Math.sqrt(rnd()), r2 = rnd(), a = r1 * (1 - r2), b = r1 * r2;
            const lx = P[j] + P[j + 3] * a + P[j + 6] * b - px, ly = P[j + 1] + P[j + 4] * a + P[j + 7] * b - py, lz = P[j + 2] + P[j + 5] * a + P[j + 8] * b - pz;
            const d2 = lx * lx + ly * ly + lz * lz, d = Math.sqrt(d2), c = (lx * nx + ly * ny + lz * nz) / d, cp = Math.abs(lx * P[j + 9] + ly * P[j + 10] + lz * P[j + 11]) / d;
            if (c > 0 && cp > 1e-4 && !blocked(ox, oy, oz, lx / d, ly / d, lz / d, 1e7)) {
              const f = c * cp * P[j + 12] / Math.max(d2, 400) / pdf;
              skyAt(lx / d, ly / d, lz / d, false); er += Ox * f; eg += Oy * f; eb += Oz * f;
            }
          }
        }
      }
      Ox = er; Oy = eg; Oz = eb;
    }
    const WL = new Float64Array(64), WJ = new Int32Array(64), PMAX = 48, PW = new Float64Array(PMAX);
    function throughWindow(ox, oy, oz, dx, dy, dz, kx, kz) {   // does this ray leave through one of the windows sampled from (kx, kz)?
      const list = S.pgrid.get(Math.floor(kx / S.CELL) + ',' + Math.floor(kz / S.CELL)); if (!list) return false;
      const P = S.P;
      for (let q = 0; q < list.length; q++) {
        const j = list[q] * 16, e1x = P[j + 3], e1y = P[j + 4], e1z = P[j + 5], e2x = P[j + 6], e2y = P[j + 7], e2z = P[j + 8];
        const hx = dy * e2z - dz * e2y, hy = dz * e2x - dx * e2z, hz = dx * e2y - dy * e2x, det = e1x * hx + e1y * hy + e1z * hz; if (Math.abs(det) < 1e-12) continue;
        const f = 1 / det, sx = ox - P[j], sy = oy - P[j + 1], sz = oz - P[j + 2], u = f * (sx * hx + sy * hy + sz * hz); if (u < 0 || u > 1) continue;
        const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x, v = f * (dx * qx + dy * qy + dz * qz); if (v < 0 || u + v > 1) continue;
        if (f * (e2x * qx + e2y * qy + e2z * qz) > 0) return true;
      }
      return false;
    }
    /* light arriving at a point along a direction, after up to depth bounces (direct light at each bounce) */
    function incoming(ox, oy, oz, dx, dy, dz, depth, disk, kx, kz) {   // (kx, kz): where the first direct() was asked, for its windows
      let tr = 1, tg = 1, tb = 1, lr = 0, lg = 0, lb = 0;
      if (kx === undefined) { kx = ox; kz = oz; }
      for (let b = 0; b < depth; b++) {
        const t = trace(ox, oy, oz, dx, dy, dz, 1e7, false);
        if (t === Infinity) {
          if (!(disk && b === 0) && S.nP && S.sky.portals && throughWindow(ox, oy, oz, dx, dy, dz, kx, kz)) break;   // already counted, by the window sample at the last stop
          skyAt(dx, dy, dz, disk && b === 0); lr += tr * Ox; lg += tg * Oy; lb += tb * Oz; break;
        }
        const k = hitI, hx = ox + dx * t, hy = oy + dy * t, hz = oz + dz * t;
        let nx = S.tn[k * 3], ny = S.tn[k * 3 + 1], nz = S.tn[k * 3 + 2]; if (nx * dx + ny * dy + nz * dz > 0) { nx = -nx; ny = -ny; nz = -nz; }
        const ar = S.ta[k * 3], ag = S.ta[k * 3 + 1], ab = S.ta[k * 3 + 2];
        direct(hx, hy, hz, nx, ny, nz);
        lr += tr * ar / PI * Ox; lg += tg * ag / PI * Oy; lb += tb * ab / PI * Oz;
        if (b + 1 === depth) {   // what further bounces would add, roughly: more of the light that reached this spot
          const f = S.sky.further; lr += tr * ar / PI * Ox * f; lg += tg * ag / PI * Oy * f; lb += tb * ab / PI * Oz * f; break;
        }
        tr *= ar; tg *= ag; tb *= ab;
        cosine(nx, ny, nz); dx = Ox; dy = Oy; dz = Oz; ox = hx + nx * EPS; oy = hy + ny * EPS; oz = hz + nz * EPS; kx = hx; kz = hz; disk = false;
      }
      Ox = lr; Oy = lg; Oz = lb;
    }
    const clampL = (v, m) => v > m ? m : v;
    /* one sample for a band of pixels */
    function job(m) {
      const {W, y0, y1, pass, cam, alb, nrm, dist, gls} = m, H = m.H, out = new Float32Array((y1 - y0) * W * 9), k = S.sky, MAXL = k.maxL;
      for (let y = y0; y < y1; y++) for (let x = 0; x < W; x++) {
        const p = (y - y0) * W + x, q = p * 4, o = p * 9;
        seed = (Math.imul(x + 1, 73856093) ^ Math.imul(y + 1, 19349663) ^ Math.imul(pass + 1, 83492791)) | 1;
        rnd(); rnd();
        const sx = ((x + .5 + cam.jx) / W) * 2 - 1, sy = ((y + .5 + cam.jy) / H) * 2 - 1;   // rows run from the bottom
        let dx = cam.fx + sx * cam.tx * cam.rx + sy * cam.ty * cam.ux, dy = cam.fy + sx * cam.tx * cam.ry + sy * cam.ty * cam.uy, dz = cam.fz + sx * cam.tx * cam.rz + sy * cam.ty * cam.uz;
        const dl = Math.hypot(dx, dy, dz); dx /= dl; dy /= dl; dz /= dl;
        const v = dist[q] / 255 + dist[q + 1] / 65025 + dist[q + 2] / 16581375 + dist[q + 3] / 4228250625;
        let ir = 0, ig = 0, ib = 0, jr = 0, jg = 0, jb = 0, ar = 0, ag = 0, ab = 0;   // i: straight from the lights, j: bounced, a: on top
        if (v <= 0) {   // nothing there: the sky, or the ground beyond what was drawn
          if (dy < -1e-4 && cam.ey > 0) {
            const t = -cam.ey / dy, px = cam.ex + dx * t, pz = cam.ez + dz * t;
            direct(px, 0, pz, 0, 1, 0, true);   // out here it's open: the sun, and the whole sky
            ar = k.ga[0] * (Ox / PI + k.sa[0]); ag = k.ga[1] * (Oy / PI + k.sa[1]); ab = k.ga[2] * (Oz / PI + k.sa[2]);
          } else { skyAt(dx, dy, dz, true); ar = Ox; ag = Oy; ab = Oz; }
        } else {
          const d = v * cam.far, px = cam.ex + dx * d, py = cam.ey + dy * d, pz = cam.ez + dz * d;
          let nx = nrm[q] / 127.5 - 1, ny = nrm[q + 1] / 127.5 - 1, nz = nrm[q + 2] / 127.5 - 1; const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
          if (nx * dx + ny * dy + nz * dz > 0) { nx = -nx; ny = -ny; nz = -nz; }
          let gloss = alb[q + 3] / 255; const metal = gloss > .95;
          if (!metal && ny > .9 && py > .3 && py < 3) gloss = Math.max(gloss, .12);   // floors have a little sheen
          direct(px, py, pz, nx, ny, nz); let er = Ox, eg = Oy, eb = Oz;
          cosine(nx, ny, nz); incoming(px + nx * EPS, py + ny * EPS, pz + nz * EPS, Ox, Oy, Oz, 2, false, px, pz);
          ir = er / PI; ig = eg / PI; ib = eb / PI; jr = clampL(Ox, MAXL); jg = clampL(Oy, MAXL); jb = clampL(Oz, MAXL);
          if (ny > .9 && py < .3) {   // the ground: finished here, so it meets the ground beyond without a seam
            ar = k.ga[0] * (ir + jr); ag = k.ga[1] * (ig + jg); ab = k.ga[2] * (ib + jb); ir = ig = ib = jr = jg = jb = 0; gloss = 0;
          }
          const cv = -(nx * dx + ny * dy + nz * dz), fr = Math.pow(1 - Math.max(0, cv), 5);
          const ks = metal ? .75 : Math.min(.9, gloss * (.3 + 1.7 * fr));
          if (ks > .005) {   // a glossy reflection: around the mirror direction, tighter the glossier
            const rx = dx + 2 * cv * nx, ry = dy + 2 * cv * ny, rz = dz + 2 * cv * nz, e = metal ? 300 : 6 + gloss * 500;
            const r1 = rnd(), r2 = rnd(), ct = Math.pow(r1, 1 / (e + 1)), st = Math.sqrt(1 - ct * ct), f = 2 * PI * r2;
            around(rx, ry, rz, Math.cos(f) * st, Math.sin(f) * st, ct);
            let wx = Ox, wy = Oy, wz = Oz; if (wx * nx + wy * ny + wz * nz <= 0) { wx = rx; wy = ry; wz = rz; }
            incoming(px + nx * EPS, py + ny * EPS, pz + nz * EPS, wx, wy, wz, metal || gloss > .5 ? 2 : 1, true);   // a sheen needs only one bounce
            const tint = metal ? [alb[q] / 255, alb[q + 1] / 255, alb[q + 2] / 255] : null;
            ar += ks * clampL(Ox, MAXL * 4) * (tint ? tint[0] * tint[0] : 1); ag += ks * clampL(Oy, MAXL * 4) * (tint ? tint[1] * tint[1] : 1); ab += ks * clampL(Oz, MAXL * 4) * (tint ? tint[2] * tint[2] : 1);
            ir *= 1 - ks; ig *= 1 - ks; ib *= 1 - ks; jr *= 1 - ks; jg *= 1 - ks; jb *= 1 - ks;
          }
          if (S.nL && ny < -.9) {   // the lamps themselves, on the ceiling
            const list = S.grid.get(Math.floor(px / S.CELL) + ',' + Math.floor(pz / S.CELL));
            if (list) for (const j of list) { const L = S.L, a = j * 8; if (Math.abs(L[a + 1] + L[a + 7] - py) < 3 && Math.hypot(L[a] - px, L[a + 2] - pz) < 14) { ar += k.lampL[0]; ag += k.lampL[1]; ab += k.lampL[2]; break; } }
          }
        }
        if (gls[q + 3] > 4) {   // window glass in front: a little darker, a little green, and the sky reflected in it
          let gx = gls[q] / 127.5 - 1, gy = gls[q + 1] / 127.5 - 1, gz = gls[q + 2] / 127.5 - 1; const gl = Math.hypot(gx, gy, gz) || 1; gx /= gl; gy /= gl; gz /= gl;
          const c = Math.abs(gx * dx + gy * dy + gz * dz), fr = .04 + .96 * Math.pow(1 - c, 5), s = gx * dx + gy * dy + gz * dz;
          skyAt(dx - 2 * s * gx, dy - 2 * s * gy, dz - 2 * s * gz, true);
          const T = 1 - fr, tr = T * .9, tg = T * .95, tb = T * .93;
          ir *= tr; ig *= tg; ib *= tb; jr *= tr; jg *= tg; jb *= tb; ar = ar * tr + fr * Ox; ag = ag * tg + fr * Oy; ab = ab * tb + fr * Oz;
        }
        out[o] = ir; out[o + 1] = ig; out[o + 2] = ib; out[o + 3] = jr; out[o + 4] = jg; out[o + 5] = jb; out[o + 6] = ar; out[o + 7] = ag; out[o + 8] = ab;
      }
      return out;
    }

    /* ----- cleaning up noise: an edge-aware blur of the light (not the colours), guided by which way surfaces face, how far
     * away they are and how noisy each pixel still is, several times at growing spacing. The light that bounces diffusely and
     * the glossy reflections are cleaned separately. ----- */
    function denoise(m) {   // three layers, each cleaned on its own terms: straight light, bounced light, and what's on top (reflections, the ground)
      const {W, H, buf, nrm, dist, n: passes} = m, n = W * H, CH = 3;
      const SIG = [4, 7, 4], REL = [.02, .12, .02];   // how sure a difference must be before it counts as an edge: bounced light is smooth
      let a = buf, b = new Float32Array(n * 9);   // buf was handed over, so it's worked on in place
      const N = new Int8Array(n * 3), Dd = new Float32Array(n), K = [1 / 16, 1 / 4, 3 / 8, 1 / 4, 1 / 16];
      for (let i = 0; i < n; i++) {
        const q = i * 4; let x = nrm[q] / 127.5 - 1, y = nrm[q + 1] / 127.5 - 1, z = nrm[q + 2] / 127.5 - 1; const l = Math.hypot(x, y, z) || 1;
        N[i * 3] = Math.round(x / l * 127); N[i * 3 + 1] = Math.round(y / l * 127); N[i * 3 + 2] = Math.round(z / l * 127);
        Dd[i] = dist[q] / 255 + dist[q + 1] / 65025 + dist[q + 2] / 16581375 + dist[q + 3] / 4228250625;
      }
      const lum = (A, i) => .2126 * A[i] + .7152 * A[i + 1] + .0722 * A[i + 2];
      // how noisy each pixel is: from how it varied pass to pass, or (with only a few passes) from its neighbours
      const tv = m.var, spatial = !tv || passes < 4;
      let V = spatial ? new Float32Array(n * CH) : tv, V2 = new Float32Array(n * CH);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const i = y * W + x; if (Dd[i] <= 0) continue;
        if (!spatial) continue;
        for (let c = 0; c < CH; c++) {
          let s = 0, s2 = 0, k = 0;
          for (let v = -2; v <= 2; v++) { const yy = y + v; if (yy < 0 || yy >= H) continue; for (let u = -2; u <= 2; u++) { const xx = x + u; if (xx < 0 || xx >= W) continue; const j = yy * W + xx; if (Dd[j] <= 0) continue; const l = lum(a, j * 9 + c * 3); s += l; s2 += l * l; k++; } }
          V[i * CH + c] = k > 1 ? Math.max(0, s2 / k - (s / k) * (s / k)) : 0;
        }
      }
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {   // the estimate itself is noisy: smooth it a little
        const i = y * W + x; let s0 = 0, s1 = 0, s2 = 0, sw = 0;
        for (let v = -1; v <= 1; v++) { const yy = y + v; if (yy < 0 || yy >= H) continue; for (let u = -1; u <= 1; u++) { const xx = x + u; if (xx < 0 || xx >= W) continue; const j = yy * W + xx; if (Dd[j] <= 0) continue; const w = K[u + 2] * K[v + 2]; s0 += V[j * 3] * w; s1 += V[j * 3 + 1] * w; s2 += V[j * 3 + 2] * w; sw += w; } }
        V2[i * 3] = sw ? s0 / sw : 0; V2[i * 3 + 1] = sw ? s1 / sw : 0; V2[i * 3 + 2] = sw ? s2 / sw : 0;
      }
      { const tt = V; V = V2; V2 = tt; }
      const ex = x => 1 / (1 + x * (1 + x * (.5 + x * .1666667)));   // close enough to e^-x for weights, and much quicker
      const KK = new Float64Array(25); for (let v = 0; v < 5; v++) for (let u = 0; u < 5; u++) KK[v * 5 + u] = K[u] * K[v];
      const Lm = new Float32Array(n * 3);
      for (let it = 0, step = 1; it < 5; it++, step *= 2) {
        for (let i = 0; i < n; i++) { const i9 = i * 9; Lm[i * 3] = lum(a, i9); Lm[i * 3 + 1] = lum(a, i9 + 3); Lm[i * 3 + 2] = lum(a, i9 + 6); }
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
          const i = y * W + x, d0 = Dd[i], i9 = i * 9, i3 = i * 3;
          if (d0 <= 0) { for (let c = 0; c < 9; c++) b[i9 + c] = a[i9 + c]; V2[i3] = V[i3]; V2[i3 + 1] = V[i3 + 1]; V2[i3 + 2] = V[i3 + 2]; continue; }
          const nx = N[i3] / 16129, ny = N[i3 + 1] / 16129, nz = N[i3 + 2] / 16129;   // 127 squared: the dot below comes out from -1 to 1
          const L0 = Lm[i3], L1 = Lm[i3 + 1], L2 = Lm[i3 + 2];
          const s0 = 1 / (SIG[0] * Math.sqrt(V[i3]) + REL[0] * L0 + 1e-4), s1 = 1 / (SIG[1] * Math.sqrt(V[i3 + 1]) + REL[1] * L1 + 1e-4), s2 = 1 / (SIG[2] * Math.sqrt(V[i3 + 2]) + REL[2] * L2 + 1e-4);
          const dk = 1 / (d0 * .012 * step + 1e-7);
          let r0 = 0, g0 = 0, b0 = 0, w0 = 0, q0 = 0, r1 = 0, g1 = 0, b1 = 0, w1 = 0, q1 = 0, r2 = 0, g2 = 0, b2 = 0, w2 = 0, q2 = 0;
          for (let v = -2; v <= 2; v++) {
            const yy = y + v * step; if (yy < 0 || yy >= H) continue;
            for (let u = -2; u <= 2; u++) {
              const xx = x + u * step; if (xx < 0 || xx >= W) continue;
              const j = yy * W + xx, dj = Dd[j]; if (dj <= 0) continue;
              const j3 = j * 3, nd = nx * N[j3] + ny * N[j3 + 1] + nz * N[j3 + 2]; if (nd < .8) continue;
              const dd = Math.abs(dj - d0) * dk; if (dd > 4) continue;
              const n2 = nd * nd, n4 = n2 * n2, n8 = n4 * n4, wg = KK[(v + 2) * 5 + u + 2] * n8 * n8 * ex(dd), j9 = j * 9;
              let w = wg * ex(Math.abs(Lm[j3] - L0) * s0);
              r0 += a[j9] * w; g0 += a[j9 + 1] * w; b0 += a[j9 + 2] * w; w0 += w; q0 += w * w * V[j3];
              w = wg * ex(Math.abs(Lm[j3 + 1] - L1) * s1);
              r1 += a[j9 + 3] * w; g1 += a[j9 + 4] * w; b1 += a[j9 + 5] * w; w1 += w; q1 += w * w * V[j3 + 1];
              w = wg * ex(Math.abs(Lm[j3 + 2] - L2) * s2);
              r2 += a[j9 + 6] * w; g2 += a[j9 + 7] * w; b2 += a[j9 + 8] * w; w2 += w; q2 += w * w * V[j3 + 2];
            }
          }
          // the centre always counts, so every weight sum is above zero
          b[i9] = r0 / w0; b[i9 + 1] = g0 / w0; b[i9 + 2] = b0 / w0; V2[i3] = q0 / (w0 * w0);
          b[i9 + 3] = r1 / w1; b[i9 + 4] = g1 / w1; b[i9 + 5] = b1 / w1; V2[i3 + 1] = q1 / (w1 * w1);
          b[i9 + 6] = r2 / w2; b[i9 + 7] = g2 / w2; b[i9 + 8] = b2 / w2; V2[i3 + 2] = q2 / (w2 * w2);
        }
        let tt = a; a = b; b = tt; tt = V; V = V2; V2 = tt;
      }
      return a;
    }

    self.onmessage = e => {
      const m = e.data;
      try {
        if (m.type === 'scene') { const t0 = Date.now(); S = build(m); self.postMessage({type: 'ready', ms: Date.now() - t0, nodes: S.nodes}); }
        else if (m.type === 'job') { const out = job(m); self.postMessage({type: 'done', id: m.id, y0: m.y0, y1: m.y1, pass: m.pass, out}, [out.buffer]); }
        else if (m.type === 'denoise') { const out = denoise(m); self.postMessage({type: 'denoised', id: m.id, out}, [out.buffer]); }
        else if (m.type === 'ray') {
          const t = trace(m.o[0], m.o[1], m.o[2], m.d[0], m.d[1], m.d[2], m.max || 1e9, false), k = hitI;
          self.postMessage(t === Infinity ? {type: 'ray', id: m.id, t: -1} : {type: 'ray', id: m.id, t, n: [S.tn[k * 3], S.tn[k * 3 + 1], S.tn[k * 3 + 2]], tag: S.ta[k * 3]});
        }
      } catch (err) { self.postMessage({type: 'error', id: m && m.id, message: String(err && err.message || err)}); }
    };
  }

  /* the four times of day: the sun (degrees above the horizon, and its bearing from the way the camera looks, clockwise), how strong and
   * what colour it is, the sky overhead and at the horizon, the room lights (0 off, 1 full), and how bright the picture is made */
  const LOOKS = {
    morning: {sun: [20, -140], sunC: [1, .82, .64], sunI: 3.2, zen: [.3, .48, .8], hor: [.92, .86, .78], skyI: .22, lamps: 0, lampC: [1, .72, .45], key: .16, wb: .45},
    midday: {sun: [55, 145], sunC: [1, .97, .92], sunI: 3.6, zen: [.28, .48, .9], hor: [.78, .85, .95], skyI: .26, lamps: 0, lampC: [1, .72, .45], key: .16, wb: .8},
    evening: {sun: [10, 115], sunC: [1, .58, .32], sunI: 2.6, zen: [.22, .27, .48], hor: [.98, .62, .42], skyI: .16, lamps: .6, lampC: [1, .72, .45], key: .15, wb: .3},
    night: {sun: null, sunC: [0, 0, 0], sunI: 0, zen: [.03, .04, .09], hor: [.06, .07, .12], skyI: .22, lamps: 1, lampC: [1, .72, .45], key: .11, wb: .45},
  };
  const LAMP_I = 16000, LAMP_DROP = 10, ALBEDO = .85, FURTHER = .8;   // FURTHER: bounces past the last one traced, as a share of its light   // a room light's strength, and how far below the ceiling it hangs (cm)
  let workerURL = null;
  function makeWorker() {   // a render worker from renderWorker's own text; null where workers can't be made
    if (typeof Worker === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined') return null;
    try {
      if (!workerURL) workerURL = URL.createObjectURL(new Blob(['(' + renderWorker.toString() + ')(self);'], {type: 'text/javascript'}));
      return new Worker(workerURL);
    } catch (e) { return null; }
  }
  function inlineWorker() {   // the same work on the page itself, a band at a time, for browsers without workers
    let dead = false;
    const w = {onmessage: null, onerror: null, postMessage(m) { setTimeout(() => { if (!dead && inner.onmessage) inner.onmessage({data: m}); }, 0); }, terminate() { dead = true; }};
    const inner = {onmessage: null, postMessage(m) { setTimeout(() => { if (!dead && w.onmessage) w.onmessage({data: m}); }, 0); }};
    renderWorker(inner);
    return w;
  }

  function create(host, model, options) {
    const o = Object.assign({furniture: true, people: true, labels: true, units: 'm'}, options || {});
    const canvas = document.createElement('canvas');
    canvas.className = 'v3dcanvas'; canvas.tabIndex = -1; canvas.setAttribute('aria-label', '3D view of the floor plan');
    const labelBox = document.createElement('div'); labelBox.className = 'v3dlabels';
    const spot = document.createElement('div'); spot.className = 'v3dspot'; spot.hidden = true;   // where a click would walk to
    host.append(canvas, labelBox, spot);
    const attrs = {antialias: true, alpha: false, depth: true, preserveDrawingBuffer: false, premultipliedAlpha: true};
    let gl = null;
    try { gl = canvas.getContext('webgl', attrs) || canvas.getContext('experimental-webgl', attrs); } catch (e) { gl = null; }
    if (!gl) { canvas.remove(); labelBox.remove(); spot.remove(); const err = new Error('WebGL is not available in this browser.'); err.code = 'nowebgl'; throw err; }
    counters.created++; counters.contextsCreated++;

    let prog = null, loc = null, bufs = {}, scene = null, cam = null, destroyed = false, failed = false, lost = false, raf = 0, patterns = false;   // patterns: the GPU can draw wall patterns
    let pp = null, coverBufs = [];   // the program for wall panels, and a buffer for each finish
    const pics = new Map(), texs = new Map();   // pictures used by finishes, by key, and their textures
    let labelEls = [], fitted = false, cssW = 0, cssH = 0, lastMVP = null, lastView = null;
    const ptrs = new Map(); let mode = null, pinch0 = null, press = null, lastTap = null, gesture = null;
    /* two ways to look: the overview orbits a point ('orbit'); walking puts your eyes 1.6 m above the floor ('walk') */
    let nav = 'orbit', walk = null, savedCam = null, fly = null, tween = null, loopRaf = 0, lastT = 0, inTick = false;
    let blockers = [], rooms2 = [], wallGrid = new Map(), wallBig = [];   // wallGrid: the walls in each SIGHT-sized square of the plan, to see what's in sight; wallBig: walls too big for it
    const SIGHT = 150;
    const keys = new Set();

    const fail = err => { if (failed || destroyed) return; failed = true; counters.errors++; try { console.warn('3D view stopped:', err); } catch (_) {} try { o.onError && o.onError(err); } catch (_) {} };
    const guard = fn => function () { if (destroyed || failed) return; try { return fn.apply(this, arguments); } catch (err) { fail(err); } };
    const tell = m => { try { o.onMode && o.onMode(m); } catch (_) {} };

    function shader(type, src) {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error('3D shader failed: ' + gl.getShaderInfoLog(s));
      return s;
    }
    function initGL() {
      let fs = null; patterns = false;
      if (gl.getExtension('OES_standard_derivatives')) { try { fs = shader(gl.FRAGMENT_SHADER, makeFS(true)); patterns = true; } catch (e) { fs = null; } }
      if (!fs) fs = shader(gl.FRAGMENT_SHADER, makeFS(false));
      const vs = shader(gl.VERTEX_SHADER, VS);
      prog = gl.createProgram(); gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
      gl.deleteShader(vs); gl.deleteShader(fs);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error('3D program failed: ' + gl.getProgramInfoLog(prog));
      loc = {P: gl.getAttribLocation(prog, 'aP'), N: gl.getAttribLocation(prog, 'aN'), C: gl.getAttribLocation(prog, 'aC'),
        M: gl.getUniformLocation(prog, 'uM'), L: gl.getUniformLocation(prog, 'uL'), F: gl.getUniformLocation(prog, 'uFlat'), A: gl.getUniformLocation(prog, 'uA'),
        O: gl.getUniformLocation(prog, 'uOut'), E: gl.getUniformLocation(prog, 'uE'), Far: gl.getUniformLocation(prog, 'uFar'), Gr: gl.getUniformLocation(prog, 'uGr')};
      gl.enable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
      pp = null; try { pp = panelProgram(gl, shader); } catch (e) { pp = null; try { console.warn('3D wall panels are off:', e); } catch (_) {} }   // without it, walls show plain
    }
    function freeBuffers() {
      for (const k in bufs) { if (bufs[k] && !lost) gl.deleteBuffer(bufs[k]); } bufs = {};
      for (const c of coverBufs) if (c.buf && !lost) gl.deleteBuffer(c.buf); coverBufs = [];
    }
    function freeTextures() { if (!lost) for (const t of texs.values()) gl.deleteTexture(t); texs.clear(); }
    const picKey = fin => fin.img ? (fin.type === 'graphic' ? 'a:' : '') + fin.img.length + ':' + fin.img.slice(-80) : '';   // a graphic's texture keeps its see-through parts
    function textureFor(fin) {   // the texture of a picture finish (null until the picture has loaded), or of a tile's relief
      const rk = reliefKey(fin);
      if (rk) {
        if (texs.has(rk)) return texs.get(rk);
        if (lost) return null;
        try { const m = reliefFor(fin), t = reliefTexture(gl, m, pp && pp.aniso); texs.set(rk, t); if (m.alb) texs.set(rk + ':alb', albedoTexture(gl, m, pp && pp.aniso)); return t; } catch (e) { return null; }
      }
      const key = picKey(fin); if (!key) return null;
      if (texs.has(key)) return texs.get(key);
      let p = pics.get(key);
      if (!p) {
        p = {img: new Image(), ok: false}; pics.set(key, p);
        p.img.onload = guard(() => { p.ok = true; if (!lost && scene) { for (const c of [...coverBufs, ...(gbufs && gbufs.covers || [])]) if (picKey(c.fin) === key) c.tex = textureFor(c.fin); requestDraw(); } });
        p.img.src = fin.img;
      }
      if (!p.ok || lost) return null;
      try { const t = makeTexture(gl, p.img, pp && pp.aniso, fin.type === 'graphic'); texs.set(key, t); return t; } catch (e) { return null; }
    }
    function upload() {
      freeBuffers();
      for (const k of ['solid', 'glass', 'lines', 'shade']) {
        if (!scene[k].count) continue;
        const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, scene[k].data, gl.STATIC_DRAW); bufs[k] = b;
      }
      if (pp) for (const c of scene.covers || []) {
        const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, c.data, gl.STATIC_DRAW);
        const tex = c.fin.type === 'image' || c.fin.type === 'graphic' || RELIEF[c.fin.type] ? textureFor(c.fin) : null;
        coverBufs.push({buf: b, count: c.count, fin: c.fin, tex, tex2: MOSAIC[c.fin.type] ? texs.get(reliefKey(c.fin) + ':alb') || null : null});
      }
    }
    const measure = (() => { const c = document.createElement('canvas').getContext('2d'); if (c) c.font = '650 12.5px ' + FONT; return t => (c ? c.measureText(t).width : t.length * 7.4) + 16; })();
    function setLabels() {
      labelBox.textContent = ''; labelEls = [];
      for (const l of scene.labels) { const el = document.createElement('div'); el.className = 'v3dlabel'; el.textContent = l.name; labelBox.append(el); labelEls.push(el); l.w = measure(l.name); l.vis = null; }
      labelBox.style.display = o.labels ? '' : 'none';
    }
    /* what you can't walk through: walls, windows and closed doors (open and half-open doorways, and openings, let you through) */
    function buildBlockers() {
      blockers = []; rooms2 = []; wallGrid = new Map(); wallBig = [];
      const addPoly = (pts, wall) => {
        const q = (pts || []).filter(p => p && isFinite(p.x) && isFinite(p.y)).map(p => ({x: +p.x, y: +p.y})); if (q.length < 3) return;
        let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity; for (const p of q) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
        const b = {q, x0, x1, y0, y1}; blockers.push(b);
        if (!wall) return;
        const i0 = Math.floor(x0 / SIGHT), i1 = Math.floor(x1 / SIGHT), j0 = Math.floor(y0 / SIGHT), j1 = Math.floor(y1 / SIGHT);
        if ((i1 - i0 + 1) * (j1 - j0 + 1) > 400) { wallBig.push(b); return; }   // a long slanting wall: checked every time instead
        for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const k = i + ',' + j; if (!wallGrid.has(k)) wallGrid.set(k, []); wallGrid.get(k).push(b); }
      };
      for (const w of model.walls || []) for (const part of w.parts || []) addPoly(part.poly, true);
      for (const op of model.openings || []) if (op.type === 'window' || ((op.type === 'door' || op.type === 'door2' || op.type === 'slide') && op.state === 'closed')) addPoly(op.quad, false);   // you can't walk through a window or a closed door (they don't hide room names)
      for (const r of model.rooms || []) {
        const pts = (r.pts || []).filter(p => p && isFinite(p.x) && isFinite(p.y)); if (pts.length < 3) continue;
        rooms2.push({pts, area: Math.abs(area2(pts)), label: r.label && isFinite(r.label.x) && isFinite(r.label.y) ? r.label : null});
      }
    }
    /* ----- painting from the 3D view: what's under the pointer (a wall, a room's floor, or something else), and a highlight
     * the editor puts on the wall faces a click would change ----- */
    let painting = false, picker = null, hl = null, hoverRaf = 0, hoverAt = null;
    function buildPicker() {   // the surfaces you can point at, tagged 1 for walls (and their panels), 2 for floors, 10 and up for objects, -1 and down for doors, 0 for the rest
      const sd = scene.solid.data, nS = scene.solid.count / 3 | 0, rg = scene.ranges || {walls: 0, floors: 0};
      let nT = nS; for (const c of scene.covers || []) nT += c.count / 3 | 0;
      const pos = new Float32Array(nT * 9), tag = new Float32Array(nT * 3); let k = 0;
      for (let i = 0; i < nS; i++, k++) {
        for (let j = 0; j < 3; j++) { const s = (i * 3 + j) * 10; pos[k * 9 + j * 3] = sd[s]; pos[k * 9 + j * 3 + 1] = sd[s + 1]; pos[k * 9 + j * 3 + 2] = sd[s + 2]; }
        tag[k * 3] = i * 3 < rg.walls ? 1 : i * 3 < rg.floors ? 2 : 0;
      }
      for (const r of scene.itemRanges || []) for (let i = r.s0 / 3 | 0; i < r.s1 / 3; i++) tag[i * 3] = 10 + r.i;
      const doors = scene.doorRanges || [], dTag = id => { const j = doors.findIndex(r => r.id === id); return j < 0 ? 0 : -1 - j; };   // doors: -1, -2, ...
      doors.forEach((r, j) => { for (let i = r.s0 / 3 | 0; i < r.s1 / 3; i++) tag[i * 3] = -1 - j; });
      for (const c of scene.covers || []) {
        const d = c.data, n = c.count / 3 | 0, k0 = k;
        for (let i = 0; i < n; i++, k++) { for (let j = 0; j < 3; j++) { const s = (i * 3 + j) * 12; pos[k * 9 + j * 3] = d[s]; pos[k * 9 + j * 3 + 1] = d[s + 1]; pos[k * 9 + j * 3 + 2] = d[s + 2]; } tag[k * 3] = 1; }
        for (const r of c.doors || []) { const v = dTag(r.id); for (let i = r.s0 / 3 | 0; i < r.s1 / 3; i++) tag[(k0 + i) * 3] = v; }
        for (const r of c.items || []) { const ir = (scene.itemRanges || []).find(q => q.id === r.id); if (ir) for (let i = r.s0 / 3 | 0; i < r.s1 / 3; i++) tag[(k0 + i) * 3] = 10 + ir.i; }   // a wall graphic
      }
      const out = [], self = {postMessage: m => out.push(m)}; renderWorker(self);
      self.onmessage({data: {type: 'scene', pos, alb: tag, lights: new Float32Array(0), portals: new Float32Array(0), sky: {}}});
      return {ask(o3, d3) { out.length = 0; self.onmessage({data: {type: 'ray', id: 0, o: o3, d: d3}}); return out[0]; }};
    }
    function pickAt(sx, sy) {   // {kind: 'wall' | 'floor' | 'item' (with its id) | 'other', p, n (toward you)}, or null for the sky
      if (!scene || !isFinite(sx) || !isFinite(sy)) return null;
      if (!picker) picker = buildPicker();
      const ray = rayAt(sx, sy, viewNow()), r = picker.ask(ray.o, ray.d);
      if (!r || r.t < 0 || r.type !== 'ray') return null;
      let n = r.n; if (n[0] * ray.d[0] + n[1] * ray.d[1] + n[2] * ray.d[2] > 0) n = [-n[0], -n[1], -n[2]];
      const p = [ray.o[0] + ray.d[0] * r.t, ray.o[1] + ray.d[1] * r.t, ray.o[2] + ray.d[2] * r.t];
      if (r.tag >= 10) { const ir = (scene.itemRanges || [])[Math.round(r.tag) - 10]; if (ir) return {kind: 'item', id: ir.id, p, n}; }
      if (r.tag < -.5) { const dr = (scene.doorRanges || [])[Math.round(-r.tag) - 1]; if (dr) return {kind: 'door', id: dr.id, p, n}; }
      return {kind: r.tag === 1 ? 'wall' : r.tag === 2 ? 'floor' : 'other', p, n};
    }
    function setHighlight(h) {   // h: {quads: [[[x, y, z] x4], ...], fill: '#rrggbb', line: '#rrggbb'}, or null
      if (hl && !lost) { gl.deleteBuffer(hl.f); gl.deleteBuffer(hl.l); }
      hl = null;
      if (h && h.quads && h.quads.length && !lost) {
        const fc = hex(h.fill || '#ffffff'), lc = hex(h.line || '#1f7fc0'), F = [], Lw = [];
        const v = (A, p, c, a) => A.push(p[0], p[1], p[2], 0, 1, 0, c[0], c[1], c[2], a);
        for (const q of h.quads) {
          if (!Array.isArray(q) || q.length !== 4 || !q.every(p => Array.isArray(p) && p.length === 3 && p.every(isFinite))) continue;
          for (const i of [0, 1, 2, 0, 2, 3]) v(F, q[i], fc, .55);
          for (let i = 0; i < 4; i++) { v(Lw, q[i], lc, 1); v(Lw, q[(i + 1) % 4], lc, 1); }
        }
        if (F.length) {
          const f = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, f); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(F), gl.STATIC_DRAW);
          const l = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, l); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(Lw), gl.STATIC_DRAW);
          hl = {f, l, nf: F.length / 10, nl: Lw.length / 10};
        }
      }
      requestDraw();
    }
    const hoverNow = () => {   // tell the editor what's under the pointer (once a frame at most)
      hoverRaf = 0; if (destroyed || drag3) return;
      const cb = painting ? o.onPaintHover : moving ? o.onMoveHover : null; if (!cb) return;
      try { cb(hoverAt ? {x: hoverAt.x, y: hoverAt.y, hit: pickAt(hoverAt.x, hoverAt.y)} : null); } catch (err) { console.warn('3D view:', err); }
    };
    const hover = p => { hoverAt = p; if (!hoverRaf) hoverRaf = requestAnimationFrame(hoverNow); };
    function setPainting(on) { painting = !!on; host.classList.toggle('painting', painting); if (!painting) { hoverAt = null; setHighlight(null); } else spot.hidden = true; }

    /* ----- moving objects: outlines round the one under the pointer and the selected ones, and the one being dragged, which
     * is built on its own and drawn moved by an offset while the rest of the scene is built without it ----- */
    let moving = false, marks = {hover: null, sel: []}, markBuf = null, drag3 = null, ghost = null, gbufs = null;
    const boxCache = new Map();   // the box round each object in its own frame, from what was built
    function itemBox(id) {   // the eight corners of the box round an object, where it is now (moved, while it's being dragged)
      const g = drag3 && drag3.id === id && ghost, src = g ? ghost : scene; if (!src || !src.itemRanges) return null;
      const r = src.itemRanges.find(q => q.id === id), it = (model.items || []).find(i => i.id === id); if (!r || !it) return null;
      const a = (+it.rot || 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), key = id + (g ? '|g' : '|s');
      let b = boxCache.get(key);
      if (!b) {
        const v = src.solid.data; b = [Infinity, -Infinity, Infinity, -Infinity, Infinity, -Infinity];
        for (let i = r.s0; i < r.s1; i++) {
          const q = i * 10, dx = v[q] - it.x, dz = v[q + 2] - it.y, u = dx * c + dz * s, w = -dx * s + dz * c;
          b[0] = Math.min(b[0], u); b[1] = Math.max(b[1], u); b[2] = Math.min(b[2], w); b[3] = Math.max(b[3], w); b[4] = Math.min(b[4], v[q + 1]); b[5] = Math.max(b[5], v[q + 1]);
        }
        boxCache.set(key, b);
      }
      const off = g ? drag3.off : [0, 0, 0], out = [];
      for (const y of [b[4], b[5]]) for (const [u, w] of [[b[0], b[2]], [b[1], b[2]], [b[1], b[3]], [b[0], b[3]]]) out.push([it.x + u * c - w * s + off[0], y + off[1], it.y + u * s + w * c + off[2]]);
      return out;
    }
    function markLines() {   // outlines: selected in blue, the one under the pointer in grey; faint where something's in front
      const A = [], B = [], E = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]];
      const add = (id, col) => { const k = itemBox(id); if (!k) return; for (const [i, j] of E) for (const q of [k[i], k[j]]) { A.push(q[0], q[1], q[2], 0, 1, 0, col[0], col[1], col[2], 1); B.push(q[0], q[1], q[2], 0, 1, 0, col[0], col[1], col[2], .3); } };
      for (const id of marks.sel) add(id, hex('1f7fc0'));
      if (marks.hover && !marks.sel.includes(marks.hover)) add(marks.hover, hex('5d6875'));
      return {A, B};
    }
    function uploadGhost() {
      freeGhost(); if (!ghost || lost) return; gbufs = {};
      for (const k of ['solid', 'glass', 'shade']) if (ghost[k].count) { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, ghost[k].data, gl.STATIC_DRAW); gbufs[k] = b; }
      if (pp && (ghost.covers || []).length) gbufs.covers = ghost.covers.map(c => {   // a wall graphic's picture moves with it
        const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, c.data, gl.STATIC_DRAW);
        return {buf: b, count: c.count, fin: c.fin, tex: c.fin.type === 'image' || c.fin.type === 'graphic' ? textureFor(c.fin) : null, tex2: null};
      });
    }
    function freeGhost() { if (gbufs && !lost) for (const [k, b] of Object.entries(gbufs)) { if (k === 'covers') { for (const c of b) gl.deleteBuffer(c.buf); } else gl.deleteBuffer(b); } gbufs = null; }
    function startMove(id) {
      if (!scene || lost || drag3) return false;
      const it = (model.items || []).find(i => i.id === id); if (!it) return false;
      const NI = (model.items || []).length, q = NI > 220 ? .45 : NI > 90 ? .7 : 1;
      drag3 = {id, off: [0, 0, 0], grab: null};
      scene = buildScene(Object.assign({}, model, {items: model.items.filter(i => i !== it)}), o); upload(); picker = null; boxCache.clear();
      ghost = buildScene({items: [it], defaultHeight: model.defaultHeight, graphics: model.graphics}, Object.assign({}, o, {bare: true, furniture: true, people: true, quality: q}));
      uploadGhost(); requestDraw(); return true;
    }
    function endMove(again) {   // again: build the scene as it was (the move didn't happen)
      const was = !!drag3; drag3 = null; ghost = null; freeGhost(); boxCache.clear();
      if (was && again && !destroyed) rebuild(model);
      requestDraw();
    }
    function setMoving(on) { moving = !!on; host.classList.toggle('moving', moving); if (!moving) { marks = {hover: null, sel: []}; hoverAt = null; } requestDraw(); }

    function rebuild(m) {
      picker = null;   // the surfaces changed: point at them afresh
      if (drag3) { drag3 = null; ghost = null; freeGhost(); }
      boxCache.clear();
      model = m; scene = buildScene(model, o); if (!lost) upload(); setLabels(); buildBlockers();
      if (!fitted && !scene.empty) fit();
      requestDraw();
    }

    /* ----- small vector helpers ----- */
    const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const norm3 = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
    const lookDir = (yaw, pitch) => [-Math.cos(pitch) * Math.sin(yaw), -Math.sin(pitch), -Math.cos(pitch) * Math.cos(yaw)];

    /* ----- cameras ----- */
    const EYE = 160, BODY = 28, WALK_FOV_H = 80 * Math.PI / 180, WALK_AMB = .14;
    function radius() { const b = scene.box; return .5 * Math.hypot(b.x1 - b.x0, b.z1 - b.z0, b.y1 - b.y0) || 300; }
    function limits() { const r = Math.max(radius(), 80); return {min: 30, max: r * 12 + 600, r}; }
    const eyeOf = c => { const k = Math.cos(c.pitch); return [c.t[0] + c.dist * k * Math.sin(c.yaw), c.t[1] + c.dist * Math.sin(c.pitch), c.t[2] + c.dist * k * Math.cos(c.yaw)]; };
    const aspect = () => Math.max(.3, (cssW || 800) / (cssH || 600));
    const walkFov = () => clamp(2 * Math.atan(Math.tan(WALK_FOV_H / 2) / aspect()), 50 * Math.PI / 180, 75 * Math.PI / 180);
    const orbitView = (c = cam) => ({e: eyeOf(c), t: c.t.slice(), fov: FOV, amb: 0});
    const walkView = (w = walk) => { const d = lookDir(w.yaw, w.pitch), e = [w.x, w.h, w.z]; return {e, t: [e[0] + d[0] * 100, e[1] + d[1] * 100, e[2] + d[2] * 100], fov: walkFov(), amb: WALK_AMB}; };
    const viewNow = () => fly ? fly.cur : nav === 'walk' && walk ? walkView() : orbitView();
    /* frame the whole model: the closest distance at which all eight corners of its box fit on screen */
    function fitCam(yaw = .62, pitch = .78) {
      const b = scene.box, t = [(b.x0 + b.x1) / 2, b.y1 * .18, (b.z0 + b.z1) / 2], ty = Math.tan(FOV / 2), tx = ty * aspect(), corners = [];
      for (const x of [b.x0, b.x1]) for (const y of [0, b.y1]) for (const z of [b.z0, b.z1]) corners.push([x, y, z]);
      const fits = d => {
        const e = eyeOf({yaw, pitch, dist: d, t}), f = norm3(sub3(t, e)), r = norm3(cross3(f, [0, 1, 0])), u = cross3(r, f);
        return corners.every(p => { const v = sub3(p, e), z = dot3(v, f); return z > 5 && Math.abs(dot3(v, r) / z) <= tx * .9 && Math.abs(dot3(v, u) / z) <= ty * .8; });
      };
      let lo = 20, hi = Math.max(radius(), 80) * 40;
      for (let i = 0; i < 32; i++) { const m = (lo + hi) / 2; if (fits(m)) hi = m; else lo = m; }
      return {yaw, pitch, dist: hi, t};
    }
    function fit(yaw, pitch) { cam = fitCam(yaw, pitch); fitted = !scene.empty; requestDraw(); }
    function clampTarget() {
      const b = scene.box, L = limits();
      cam.t[0] = clamp(cam.t[0], b.x0 - L.r, b.x1 + L.r); cam.t[2] = clamp(cam.t[2], b.z0 - L.r, b.z1 + L.r); cam.t[1] = clamp(cam.t[1], 0, b.y1);
    }
    /* the ray through a point on screen, and where it meets a level plane */
    function rayAt(sx, sy, v = lastView || viewNow()) {
      const e = v.e, f = norm3(sub3(v.t, e)), r = norm3(cross3(f, [0, 1, 0])), u = cross3(r, f), ty = Math.tan(v.fov / 2), tx = ty * aspect();
      const nx = (sx / (cssW || 1)) * 2 - 1, ny = 1 - (sy / (cssH || 1)) * 2;
      return {o: e, d: norm3([f[0] + r[0] * nx * tx + u[0] * ny * ty, f[1] + r[1] * nx * tx + u[1] * ny * ty, f[2] + r[2] * nx * tx + u[2] * ny * ty])};
    }
    function planeAt(sx, sy, y = 0, v) {
      if (!isFinite(sx) || !isFinite(sy)) return null;
      const ray = rayAt(sx, sy, v); if (Math.abs(ray.d[1]) < 1e-5) return null;
      const t = (y - ray.o[1]) / ray.d[1]; return t > 0 ? [ray.o[0] + ray.d[0] * t, y, ray.o[2] + ray.d[2] * t] : null;
    }

    function resize() {
      const w = Math.max(1, host.clientWidth), h = Math.max(1, host.clientHeight), dpr = Math.min(window.devicePixelRatio || 1, 2);
      cssW = w; cssH = h;
      const W = Math.round(w * dpr), H = Math.round(h * dpr);
      if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    }
    function draw() {
      if (destroyed || lost || !scene || !cam) return;
      resize();
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(C.bg[0], C.bg[1], C.bg[2], 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      const v = viewNow(), r = limits().r, close = nav === 'walk' || !!fly;
      const near = close ? 4 : clamp(cam.dist * .02, 1, 200), far = (close ? 0 : cam.dist) + r * 8 + 5000;
      const mvp = mul(perspective(v.fov, cssW / cssH, near, far), lookAt(v.e, v.t, [0, 1, 0])); lastMVP = mvp; lastView = v;
      gl.useProgram(prog); gl.uniformMatrix4fv(loc.M, false, mvp); gl.uniform3fv(loc.L, LIGHT); gl.uniform1f(loc.A, v.amb || 0); gl.uniform1f(loc.O, 0);   // rooms are lit a little brighter from inside
      const bind = b => {
        gl.bindBuffer(gl.ARRAY_BUFFER, b);
        gl.enableVertexAttribArray(loc.P); gl.vertexAttribPointer(loc.P, 3, gl.FLOAT, false, 40, 0);
        gl.enableVertexAttribArray(loc.N); gl.vertexAttribPointer(loc.N, 3, gl.FLOAT, false, 40, 12);
        gl.enableVertexAttribArray(loc.C); gl.vertexAttribPointer(loc.C, 4, gl.FLOAT, false, 40, 24);
      };
      gl.disable(gl.BLEND); gl.depthMask(true);
      if (bufs.solid) { gl.uniform1f(loc.F, 0); bind(bufs.solid); gl.drawArrays(gl.TRIANGLES, 0, scene.solid.count); }
      const gm = ghost && gbufs ? mul(mvp, new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, drag3.off[0], drag3.off[1], drag3.off[2], 1])) : null;   // the object being moved
      const asGhost = (k, mode) => { if (!gm || !gbufs[k]) return; gl.uniformMatrix4fv(loc.M, false, gm); bind(gbufs[k]); gl.drawArrays(mode, 0, ghost[k].count); gl.uniformMatrix4fv(loc.M, false, mvp); };
      gl.uniform1f(loc.F, 0); asGhost('solid', gl.TRIANGLES);
      if (pp && coverBufs.length) {   // panels and wallpaper on the walls, then back to the main program
        drawCovers(gl, pp, coverBufs, {mvp, light: LIGHT, amb: v.amb || 0, eye: v.e, px: 2 * Math.tan(v.fov / 2) / Math.max(1, canvas.height)});
        gl.useProgram(prog);
      }
      if (pp && gm && gbufs.covers) { drawCovers(gl, pp, gbufs.covers, {mvp: gm, light: LIGHT, amb: v.amb || 0, eye: v.e, px: 2 * Math.tan(v.fov / 2) / Math.max(1, canvas.height)}); gl.useProgram(prog); gl.uniformMatrix4fv(loc.M, false, mvp); }
      if (bufs.lines) { gl.uniform1f(loc.F, 1); bind(bufs.lines); gl.drawArrays(gl.LINES, 0, scene.lines.count); }
      if (bufs.shade) {   // soft shadows: blended over the floor, nudged toward the eye so they never flicker
        gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
        gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(-1, -4);
        gl.uniform1f(loc.F, 1); bind(bufs.shade); gl.drawArrays(gl.TRIANGLES, 0, scene.shade.count); asGhost('shade', gl.TRIANGLES);
        gl.disable(gl.POLYGON_OFFSET_FILL); gl.depthMask(true); gl.disable(gl.BLEND);
      }
      if (bufs.glass) {
        gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
        gl.uniform1f(loc.F, 0); bind(bufs.glass); gl.drawArrays(gl.TRIANGLES, 0, scene.glass.count);
        gl.depthMask(true); gl.disable(gl.BLEND);
      }
      if (gm && gbufs.glass) { gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); gl.uniform1f(loc.F, 0); asGhost('glass', gl.TRIANGLES); gl.depthMask(true); gl.disable(gl.BLEND); }
      if (moving && (marks.hover || marks.sel.length)) {
        const {A, B} = markLines();
        if (A.length) {
          if (!markBuf) markBuf = gl.createBuffer();
          gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); gl.uniform1f(loc.F, 1);
          gl.bindBuffer(gl.ARRAY_BUFFER, markBuf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(B), gl.DYNAMIC_DRAW); bind(markBuf);
          gl.depthFunc(gl.ALWAYS); gl.drawArrays(gl.LINES, 0, B.length / 10); gl.depthFunc(gl.LESS);
          gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(A), gl.DYNAMIC_DRAW); bind(markBuf); gl.drawArrays(gl.LINES, 0, A.length / 10);
          gl.depthMask(true); gl.disable(gl.BLEND);
        }
      }
      if (hl) {   // what a click would paint: see-through in the brush's colour, outlined, a little in front of the wall
        gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
        gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(-2, -8);
        gl.uniform1f(loc.F, 1); bind(hl.f); gl.drawArrays(gl.TRIANGLES, 0, hl.nf);
        gl.disable(gl.POLYGON_OFFSET_FILL); bind(hl.l); gl.drawArrays(gl.LINES, 0, hl.nl);
        gl.depthMask(true); gl.disable(gl.BLEND);
      }
      placeLabels();
    }
    function project(x, y, z) {
      const m = lastMVP; if (!m) return null;
      const cx = m[0] * x + m[4] * y + m[8] * z + m[12], cy = m[1] * x + m[5] * y + m[9] * z + m[13], cw = m[3] * x + m[7] * y + m[11] * z + m[15];
      if (cw <= 1e-6) return null;
      return {x: (cx / cw * .5 + .5) * cssW, y: (1 - (cy / cw * .5 + .5)) * cssH};
    }
    function toScreen(x, y, z) {
      const p = project(x, y, z); if (!p) return null;
      return p.x < -40 || p.y < -20 || p.x > cssW + 40 || p.y > cssH + 20 ? null : p;
    }
    /* can you see from one point of the plan to another, at eye level? Walls are in the way; doorways and window glass aren't */
    function inSight(ax, az, bx, bz) {
      const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz), n = Math.max(1, Math.ceil(len / (SIGHT / 4))), seen = new Set();
      const crosses = (p, q) => {   // does the segment p→q cross the sight line?
        const d1 = (bx - ax) * (p.y - az) - (bz - az) * (p.x - ax), d2 = (bx - ax) * (q.y - az) - (bz - az) * (q.x - ax);
        const d3 = (q.x - p.x) * (az - p.y) - (q.y - p.y) * (ax - p.x), d4 = (q.x - p.x) * (bz - p.y) - (q.y - p.y) * (bx - p.x);
        return ((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0));
      };
      const blocks = b => {
        if (seen.has(b)) return false; seen.add(b);
        if (Math.max(ax, bx) < b.x0 || Math.min(ax, bx) > b.x1 || Math.max(az, bz) < b.y0 || Math.min(az, bz) > b.y1) return false;
        const q = b.q; for (let i = 0, j = q.length - 1; i < q.length; j = i++) if (crosses(q[j], q[i])) return true;
        return false;
      };
      for (const b of wallBig) if (blocks(b)) return false;
      for (let k = 0; k <= n; k++) {
        const list = wallGrid.get(Math.floor((ax + dx * k / n) / SIGHT) + ',' + Math.floor((az + dz * k / n) / SIGHT)); if (!list) continue;
        for (const b of list) if (blocks(b)) return false;
      }
      return true;
    }
    /* room names: hide any that would overlap one already shown (greedy, with a coarse grid to keep it fast); when walking, also
     * any behind a wall */
    function placeLabels() {
      if (!o.labels) return;
      const walking = nav === 'walk' && walk;
      const cell = 80, grid = new Map(), key = (i, j) => i + ',' + j;
      const cells = r => { const out = []; for (let i = Math.floor(r[0] / cell); i <= Math.floor(r[2] / cell); i++) for (let j = Math.floor(r[1] / cell); j <= Math.floor(r[3] / cell); j++) out.push(key(i, j)); return out; };
      scene.labels.forEach((l, i) => {
        const el = labelEls[i]; if (!el) return;
        const p = toScreen(l.x, 4, l.y); l.vis = null;
        if (!p || (walking && !inSight(walk.x, walk.z, l.x, l.y))) { el.style.display = 'none'; return; }
        const r = [p.x - l.w / 2 - 3, p.y - 12, p.x + l.w / 2 + 3, p.y + 12], ks = cells(r);
        const clash = ks.some(k => (grid.get(k) || []).some(q => q[0] < r[2] && q[2] > r[0] && q[1] < r[3] && q[3] > r[1]));
        if (clash) { el.style.display = 'none'; return; }
        ks.forEach(k => { if (!grid.has(k)) grid.set(k, []); grid.get(k).push(r); });
        l.vis = p; el.style.display = ''; el.style.transform = `translate(${Math.round(p.x)}px, ${Math.round(p.y)}px) translate(-50%, -50%)`;
      });
    }
    function requestDraw() { if (!raf && !destroyed && !inTick) raf = requestAnimationFrame(guard(() => { raf = 0; draw(); })); }

    /* ----- animation: one short tween at a time, plus walking while keys are held ----- */
    function kick() { if (!loopRaf && !destroyed) { lastT = performance.now(); loopRaf = requestAnimationFrame(guard(tick)); } }
    function startTween(ms, step, done) { tween = {t0: performance.now(), ms: Math.max(1, ms), step, done}; kick(); }
    function settle() {   // in the overview, any new input jumps a glide (zoom, reset, leaving Walk) to its end
      const tw = tween; if (!tw || nav !== 'orbit') return;
      tween = null; inTick = true; try { tw.step(1); tw.done && tw.done(); } finally { inTick = false; } requestDraw();
    }
    function tick(t) {
      loopRaf = 0; const now = t || performance.now(), dt = clamp((now - lastT) / 1000, 0, .05); lastT = now;
      let more = false; inTick = true;
      try {
        if (tween) {
          const tw = tween, k = clamp((now - tw.t0) / tw.ms, 0, 1), ease = k < .5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
          tw.step(ease);
          if (k >= 1) { if (tween === tw) tween = null; tw.done && tw.done(); } else more = true;
        }
        if (keys.size && keyMove(dt)) more = true;
      } finally { inTick = false; }
      draw();
      if ((more || tween) && !loopRaf) loopRaf = requestAnimationFrame(guard(tick));
    }
    function flyTo(from, to, ms, done) {   // glide the eye and the point looked at, e.g. between the overview and walking
      fly = {cur: from};
      startTween(ms, k => { const L = (a, b) => a + (b - a) * k; fly = {cur: {e: from.e.map((v, i) => L(v, to.e[i])), t: from.t.map((v, i) => L(v, to.t[i])), fov: L(from.fov, to.fov), amb: L(from.amb || 0, to.amb || 0)}}; },
        () => { fly = null; done && done(); requestDraw(); });
    }

    /* ----- overview: orbit, zoom toward the pointer, drag the ground ----- */
    function orbit(dx, dy) { cam.yaw -= dx * .0085; cam.pitch = clamp(cam.pitch + dy * .0085, .06, 1.55); requestDraw(); }
    function zoomAt(k, sx, sy) {   // the point under (sx, sy) stays where it is on screen
      const L = limits(), nd = clamp(cam.dist * k, L.min, L.max), kk = nd / cam.dist; if (!isFinite(kk) || Math.abs(kk - 1) < 1e-5) return;
      const p = sx == null ? null : planeAt(sx, sy, cam.t[1], orbitView());
      if (p && Math.hypot(p[0] - cam.t[0], p[2] - cam.t[2]) < L.r * 3) { cam.t[0] = p[0] + (cam.t[0] - p[0]) * kk; cam.t[2] = p[2] + (cam.t[2] - p[2]) * kk; }
      cam.dist = nd; clampTarget(); requestDraw();
    }
    function zoomToward(sx, sy, k = .45) {   // double-click or double-tap: glide in on that spot
      const from = {t: cam.t.slice(), dist: cam.dist}; zoomAt(k, sx, sy);
      const to = {t: cam.t.slice(), dist: cam.dist}; cam.t = from.t.slice(); cam.dist = from.dist;
      startTween(380, e => { cam.t = from.t.map((v, i) => v + (to.t[i] - v) * e); cam.dist = from.dist * Math.pow(to.dist / from.dist, e); });
    }
    function panDrag(p0, p1) {   // the ground under p0 follows the pointer to p1
      const v = orbitView(), L = limits(), a = planeAt(p0.x, p0.y, cam.t[1], v), b = planeAt(p1.x, p1.y, cam.t[1], v);
      if (a && b && Math.hypot(a[0] - b[0], a[2] - b[2]) < L.r) { cam.t[0] += a[0] - b[0]; cam.t[2] += a[2] - b[2]; }
      else {   // near the horizon: move by screen distance instead
        const s = 2 * cam.dist * Math.tan(FOV / 2) / Math.max(1, cssH), cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw), dx = p1.x - p0.x, dy = p1.y - p0.y;
        cam.t[0] -= (cy * dx + sy * dy) * s; cam.t[2] -= (-sy * dx + cy * dy) * s;
      }
      clampTarget(); requestDraw();
    }

    /* ----- walking: tap the floor to go there, drag to look, keys to move; walls and windows stop you ----- */
    function collides(x, z, r = BODY) {
      for (const b of blockers) {
        if (x < b.x0 - r || x > b.x1 + r || z < b.y0 - r || z > b.y1 + r) continue;
        const q = b.q; let inside = false;
        for (let i = 0, j = q.length - 1; i < q.length; j = i++) {
          const a = q[i], c = q[j];
          if ((a.y > z) !== (c.y > z) && x < (c.x - a.x) * (z - a.y) / (c.y - a.y) + a.x) inside = !inside;
          const ex = c.x - a.x, ez = c.y - a.y, L2 = ex * ex + ez * ez, t = L2 ? clamp(((x - a.x) * ex + (z - a.y) * ez) / L2, 0, 1) : 0;
          const dx = x - (a.x + ex * t), dz = z - (a.y + ez * t); if (dx * dx + dz * dz < r * r) return true;
        }
        if (inside) return true;
      }
      return false;
    }
    const inRoom = (x, z) => rooms2.some(r => { let ins = false; const q = r.pts; for (let i = 0, j = q.length - 1; i < q.length; j = i++) if ((q[i].y > z) !== (q[j].y > z) && x < (q[j].x - q[i].x) * (z - q[i].y) / (q[j].y - q[i].y) + q[i].x) ins = !ins; return ins; });
    function freeSpot(p) {   // nearest place you could stand
      if (!collides(p.x, p.z)) return p;
      for (let rr = 10; rr <= 200; rr += 10) for (let a = 0; a < 16; a++) { const x = p.x + rr * Math.cos(a * Math.PI / 8), z = p.z + rr * Math.sin(a * Math.PI / 8); if (!collides(x, z)) return {x, z}; }
      return p;
    }
    function stepWalk(dx, dz) {   // move in small steps so you can't pass through a thin wall; slide along walls you hit
      if (!walk) return false;
      const b = scene.box, pad = 600, len = Math.hypot(dx, dz), n = Math.max(1, Math.ceil(len / 6)), sx = dx / n, sz = dz / n;
      const stuck = collides(walk.x, walk.z);
      const go = (x, z) => { x = clamp(x, b.x0 - pad, b.x1 + pad); z = clamp(z, b.z0 - pad, b.z1 + pad); if (stuck || !collides(x, z)) { walk.x = x; walk.z = z; return true; } return false; };
      let moved = false;
      for (let i = 0; i < n; i++) {
        if (go(walk.x + sx, walk.z + sz) || (Math.abs(sx) > .01 && go(walk.x + sx, walk.z)) || (Math.abs(sz) > .01 && go(walk.x, walk.z + sz))) moved = true; else break;
      }
      requestDraw(); return moved;
    }
    function stepForward(cm) { if (!walk) return; const f = lookDir(walk.yaw, 0); stepWalk(f[0] * cm, f[2] * cm); }
    function look(dx, dy) { const k = walkFov() / Math.max(1, cssH); walk.yaw += dx * k; walk.pitch = clamp(walk.pitch - dy * k, -1.25, 1.25); requestDraw(); }
    function walkToward(sx, sy) {
      if (!walk) return;
      const ray = rayAt(sx, sy, walkView()), g = planeAt(sx, sy, 0, walkView());
      let tx, tz;
      if (g && Math.hypot(g[0] - walk.x, g[2] - walk.z) < 3000) { tx = g[0]; tz = g[2]; }
      else { const hl = Math.hypot(ray.d[0], ray.d[2]) || 1; tx = walk.x + ray.d[0] / hl * 400; tz = walk.z + ray.d[2] / hl * 400; }
      const dx = tx - walk.x, dz = tz - walk.z, L = Math.hypot(dx, dz); if (L < 5) return;
      let reach = 0;
      for (let s = 4; s <= L + .01; s += 4) { if (collides(walk.x + dx * s / L, walk.z + dz * s / L)) break; reach = Math.min(s, L); }
      if (reach >= L - 4 && !collides(tx, tz)) reach = L;
      if (reach < 6) return;
      const x0 = walk.x, z0 = walk.z, x1 = x0 + dx * reach / L, z1 = z0 + dz * reach / L;
      startTween(clamp(reach / 280 * 1000, 250, 1700), e => { walk.x = x0 + (x1 - x0) * e; walk.z = z0 + (z1 - z0) * e; });
    }
    function keyMove(dt) {
      if (nav !== 'walk' || !walk || fly) return false;
      const K = k => keys.has(k);
      const f = (K('w') || K('arrowup') ? 1 : 0) - (K('s') || K('arrowdown') ? 1 : 0), s = (K('d') ? 1 : 0) - (K('a') ? 1 : 0);
      const turn = (K('arrowleft') || K('q') ? 1 : 0) - (K('arrowright') || K('e') ? 1 : 0);
      if (turn) walk.yaw += turn * 1.7 * dt;
      if (f || s) {
        const sp = (K('shift') ? 320 : 150) * dt, fx = -Math.sin(walk.yaw), fz = -Math.cos(walk.yaw), l = Math.hypot(f, s);
        stepWalk((fx * f - fz * s) / l * sp, (fz * f + fx * s) / l * sp);
      }
      return !!(f || s || turn);
    }
    function updateSpot(sx, sy) {
      if (nav !== 'walk' || fly || ptrs.size || !walk || !lastMVP) { spot.hidden = true; return; }
      const p = planeAt(sx, sy, 0, walkView()); if (!p || Math.hypot(p[0] - walk.x, p[2] - walk.z) > 2500) { spot.hidden = true; return; }
      const c = project(p[0], .5, p[2]), f = lookDir(walk.yaw, 0), q = project(p[0] - f[2] * BODY * 1.3, .5, p[2] + f[0] * BODY * 1.3);
      if (!c || !q) { spot.hidden = true; return; }
      const r = clamp(Math.hypot(q.x - c.x, q.y - c.y), 6, 90), squash = clamp(Math.abs(rayAt(sx, sy, walkView()).d[1]), .12, 1);
      spot.style.width = spot.style.height = Math.round(2 * r) + 'px';
      spot.style.transform = `translate(${Math.round(c.x)}px, ${Math.round(c.y)}px) translate(-50%, -50%) scale(1, ${squash.toFixed(3)})`;
      spot.hidden = false;
    }
    function enterWalk() {
      if (nav === 'walk' || !scene || scene.empty || fly) return false;
      const from = viewNow();
      savedCam = {yaw: cam.yaw, pitch: cam.pitch, dist: cam.dist, t: cam.t.slice()};
      // stand where the middle of the screen meets the floor if that's in a room, otherwise in the biggest room
      const c = planeAt(cssW / 2, cssH / 2, 0, orbitView());
      let at = c && inRoom(c[0], c[2]) ? {x: c[0], z: c[2]} : null;
      if (!at) { const big = rooms2.slice().sort((a, b) => b.area - a.area)[0]; if (big && big.label) at = {x: big.label.x, z: big.label.y}; }
      if (!at) { const b = scene.box; at = {x: (b.x0 + b.x1) / 2, z: (b.z0 + b.z1) / 2}; }
      at = freeSpot(at);
      walk = {x: at.x, z: at.z, h: Math.min(EYE, Math.max(60, (scene.minH || 250) - 25)), yaw: cam.yaw, pitch: .05};
      nav = 'walk'; tell('walk');
      flyTo(from, walkView(), 750);
      return true;
    }
    function exitWalk(how) {   // back to the overview you left, the whole plan ('fit'), or the view from above ('top')
      if (nav !== 'walk') return false;
      const from = viewNow(), target = how === 'top' ? fitCam(0, 1.55) : how === 'fit' || !savedCam ? fitCam() : savedCam;
      keys.clear(); spot.hidden = true; nav = 'orbit'; cam = target; tell('orbit');
      flyTo(from, orbitView(target), 650);
      return true;
    }
    function setMode(m) { return m === 'walk' ? enterWalk() : exitWalk(); }

    /* ----- input ----- */
    const at = e => { const r = canvas.getBoundingClientRect(); return {x: e.clientX - r.left, y: e.clientY - r.top}; };
    const onDown = guard(e => {
      canvas.focus({preventScroll: true});
      try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
      const p = at(e); ptrs.set(e.pointerId, p); spot.hidden = true;
      settle();
      if (ptrs.size === 1) {
        press = {id: e.pointerId, x: p.x, y: p.y, t: performance.now(), moved: 0, type: e.pointerType, button: e.button};
        mode = e.button === 2 || e.button === 1 || e.shiftKey || e.ctrlKey || e.metaKey ? 'pan' : 'drag';
        if (moving && !e.button && !e.ctrlKey && !e.metaKey && !fly) { const hit = pickAt(p.x, p.y); if (hit && hit.kind === 'item') { press.item = hit; mode = 'itemPending'; } }   // pressed on an object: it may be dragged
      } else if (ptrs.size === 2) {
        if (drag3 && o.onMoveEnd) { const id = drag3.id; try { o.onMoveEnd({id, commit: false}); } catch (err) { console.warn('3D view:', err); } }   // a second finger: not a move after all
        press = null; const [a, b] = [...ptrs.values()]; mode = 'pinch';
        pinch0 = {d: Math.hypot(a.x - b.x, a.y - b.y) || 1, dist: cam.dist, mid: {x: (a.x + b.x) / 2, y: (a.y + b.y) / 2}};
      }
      e.preventDefault();
    });
    const onMove = guard(e => {
      const p = at(e);
      if (!ptrs.has(e.pointerId)) { if (e.pointerType === 'mouse') { if (painting) hover(p); else { if (moving) hover(p); updateSpot(p.x, p.y); } } return; }
      const prev = ptrs.get(e.pointerId); ptrs.set(e.pointerId, p);
      if (press && press.id === e.pointerId) press.moved += Math.abs(p.x - prev.x) + Math.abs(p.y - prev.y);
      if (fly) return;
      if (mode === 'itemPending') {   // far enough to be a drag: move the object, if the editor agrees
        if (!press || press.moved <= 5) return;
        let ok = false; try { ok = !!(o.onMoveStart && o.onMoveStart({id: press.item.id})) && startMove(press.item.id); } catch (err) { console.warn('3D view:', err); }
        if (ok) { drag3.grab = press.item.p; mode = 'item'; } else mode = 'drag';
      }
      if (mode === 'item' && drag3) {   // the point grabbed stays under the pointer, at the height it was grabbed
        const q = planeAt(p.x, p.y, drag3.grab[1], viewNow());
        if (q && o.onMoveDrag) { const r = o.onMoveDrag({id: drag3.id, dx: q[0] - drag3.grab[0], dz: q[2] - drag3.grab[2], alt: e.altKey, shift: e.shiftKey}); if (r) { drag3.off = [r.dx, r.dy || 0, r.dz]; requestDraw(); } }
        return;
      }
      if (mode === 'drag' || (mode === 'pan' && nav === 'walk')) { if (nav === 'walk') look(p.x - prev.x, p.y - prev.y); else orbit(p.x - prev.x, p.y - prev.y); }
      else if (mode === 'pan') panDrag(prev, p);
      else if (mode === 'pinch' && ptrs.size >= 2) {
        const [a, b] = [...ptrs.values()], d = Math.hypot(a.x - b.x, a.y - b.y) || 1, mid = {x: (a.x + b.x) / 2, y: (a.y + b.y) / 2};
        if (nav === 'walk') { stepForward((d - pinch0.d) * 1.5); pinch0.d = d; }
        else { zoomAt(pinch0.dist * pinch0.d / d / cam.dist, mid.x, mid.y); panDrag(pinch0.mid, mid); }
        pinch0.mid = mid;
      }
    });
    function tap(x, y) {
      const now = performance.now(), dbl = !!lastTap && now - lastTap.t < 400 && Math.hypot(x - lastTap.x, y - lastTap.y) < 30;
      lastTap = dbl ? null : {t: now, x, y};
      if (nav === 'walk') walkToward(x, y); else if (dbl) zoomToward(x, y);
    }
    const onUp = guard(e => {
      const p = ptrs.get(e.pointerId); ptrs.delete(e.pointerId);
      const pr = press;
      if (mode === 'item' && pr && pr.id === e.pointerId) {   // let go of an object being moved
        mode = null; press = null;
        if (drag3 && o.onMoveEnd) o.onMoveEnd({id: drag3.id, commit: e.type === 'pointerup'});
        if (ptrs.size === 1) mode = 'drag';
        if (moving && e.pointerType === 'mouse' && p) hover(p);
        return;
      }
      if (pr && pr.id === e.pointerId && e.type === 'pointerup' && !pr.button && pr.moved < 8 && performance.now() - pr.t < 600 && p && !fly) {
        if (painting && o.onPaintTap) {   // a click paints; in Walk, a click on the floor still walks you there
          const hit = pickAt(p.x, p.y);
          if (nav === 'walk' && (!hit || hit.kind !== 'wall')) tap(p.x, p.y);
          else o.onPaintTap({x: p.x, y: p.y, hit, shift: e.shiftKey, alt: e.altKey, touch: e.pointerType !== 'mouse'});
        } else if (moving && o.onMoveTap) {   // a click on an object selects it; anywhere else, the usual (walking, zooming) and nothing selected
          const hit = pr.item || pickAt(p.x, p.y);
          if (hit && hit.kind === 'item') o.onMoveTap({x: p.x, y: p.y, hit, shift: e.shiftKey});
          else { tap(p.x, p.y); o.onMoveTap({x: p.x, y: p.y, hit: null, shift: e.shiftKey}); }
        } else tap(p.x, p.y);
      }
      if ((painting || moving) && e.pointerType === 'mouse' && p) hover(p);
      if (!ptrs.size) { mode = null; press = null; } else if (ptrs.size === 1) { mode = 'drag'; press = null; }
    });
    const onLeave = () => { spot.hidden = true; if (painting || moving) hover(null); };
    const onWheel = guard(e => {
      e.preventDefault(); settle(); if (fly) return;
      const dy = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1), p = at(e);
      if (nav === 'walk') { stepForward(clamp(-dy * (e.ctrlKey ? 2 : .5), -60, 60)); updateSpot(p.x, p.y); return; }
      zoomAt(Math.exp(dy * (e.ctrlKey ? .01 : .0012)), p.x, p.y);
    });
    /* Safari on a Mac sends trackpad pinches as gesture events (other browsers send ctrl + wheel, handled above) */
    const onGestureStart = guard(e => { e.preventDefault(); gesture = ptrs.size ? null : {scale: e.scale || 1}; });
    const onGestureChange = guard(e => {
      e.preventDefault(); settle(); if (!gesture || ptrs.size || fly) return;
      const s = e.scale || 1, r = s / (gesture.scale || 1); gesture.scale = s; if (!isFinite(r) || r <= 0) return;
      const p = at(e), x = isFinite(p.x) ? p.x : cssW / 2, y = isFinite(p.y) ? p.y : cssH / 2;
      if (nav === 'walk') stepForward(clamp((r - 1) * 400, -60, 60)); else zoomAt(1 / r, x, y);
    });
    const onGestureEnd = e => { e.preventDefault(); gesture = null; };
    const onMenu = e => e.preventDefault();
    const MOVE = new Set(['w', 'a', 's', 'd', 'q', 'e', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'shift']);
    const onKey = guard(e => {
      if (o.isBlocked && o.isBlocked(e)) return;
      const k = (e.key || '').toLowerCase();
      if (k === 'escape') { e.preventDefault(); if (nav === 'walk') exitWalk(); else if (o.onClose) o.onClose(); return; }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      settle(); if (fly) return;
      if (nav === 'walk') {
        if (MOVE.has(k)) { keys.add(k); kick(); if (k !== 'shift') e.preventDefault(); }
        else if (k === '0') { e.preventDefault(); exitWalk('fit'); }
        return;
      }
      const c = {x: cssW / 2, y: cssH / 2}, S = 70; let used = true;
      if (k === 'arrowleft') orbit(-14, 0); else if (k === 'arrowright') orbit(14, 0);
      else if (k === 'arrowup') orbit(0, -10); else if (k === 'arrowdown') orbit(0, 10);
      else if (k === 'w') panDrag(c, {x: c.x, y: c.y + S}); else if (k === 's') panDrag(c, {x: c.x, y: c.y - S});
      else if (k === 'a') panDrag(c, {x: c.x + S, y: c.y}); else if (k === 'd') panDrag(c, {x: c.x - S, y: c.y});
      else if (k === '+' || k === '=') zoomAt(.85); else if (k === '-' || k === '_') zoomAt(1 / .85);
      else if (k === '0') fit();
      else used = false;
      if (used) e.preventDefault();
    });
    const onKeyUp = e => { keys.delete((e.key || '').toLowerCase()); };
    const onBlur = () => keys.clear();
    const onLost = e => { e.preventDefault(); hl = null; picker = null; markBuf = null; gbufs = null; ghost = null; drag3 = null; if (rjob) { const j = rjob; j.abort(); j.fail(new Error('The browser reset the graphics, so the render stopped.')); } lost = true; bufs = {}; coverBufs = []; texs.clear(); prog = null; pp = null; try { o.onLost && o.onLost(); } catch (_) {} };
    const onRestored = guard(() => { lost = false; initGL(); upload(); try { o.onRestored && o.onRestored(); } catch (_) {} requestDraw(); });

    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onUp);
    canvas.addEventListener('pointerleave', onLeave);
    canvas.addEventListener('wheel', onWheel, {passive: false});
    canvas.addEventListener('gesturestart', onGestureStart, {passive: false});
    canvas.addEventListener('gesturechange', onGestureChange, {passive: false});
    canvas.addEventListener('gestureend', onGestureEnd, {passive: false});
    canvas.addEventListener('contextmenu', onMenu);
    canvas.addEventListener('webglcontextlost', onLost);
    canvas.addEventListener('webglcontextrestored', onRestored);
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(guard(() => requestDraw())) : null;
    const onResize = guard(() => requestDraw());
    if (ro) ro.observe(host); else window.addEventListener('resize', onResize);

    function restore(v) {   // the view someone had last time this drawing was open in 3D
      if (!v || !v.cam || !Array.isArray(v.cam.t) || ![v.cam.yaw, v.cam.pitch, v.cam.dist, ...v.cam.t].every(isFinite)) return;
      const L = limits();
      cam = {yaw: v.cam.yaw, pitch: clamp(v.cam.pitch, .06, 1.55), dist: clamp(v.cam.dist, L.min, L.max), t: v.cam.t.slice(0, 3)}; clampTarget();
      savedCam = v.saved && Array.isArray(v.saved.t) ? {yaw: v.saved.yaw, pitch: v.saved.pitch, dist: v.saved.dist, t: v.saved.t.slice(0, 3)} : null;
      if (v.nav === 'walk' && v.walk && [v.walk.x, v.walk.z, v.walk.yaw, v.walk.pitch].every(isFinite) && !scene.empty) {
        const p = freeSpot({x: v.walk.x, z: v.walk.z});
        walk = {x: p.x, z: p.z, h: Math.min(EYE, Math.max(60, (scene.minH || 250) - 25)), yaw: v.walk.yaw, pitch: clamp(v.walk.pitch, -1.25, 1.25)}; nav = 'walk';
      }
      requestDraw();
    }
    try { initGL(); resize(); rebuild(model); if (!cam) fit(); if (o.view) restore(o.view); }
    catch (err) { destroyInternal(); throw err; }

    /* ----- renders: what each pixel shows comes from the live view's own shaders; the light comes from rays traced in workers ----- */
    let rjob = null;   // the render in progress
    function render(opts) {
      if (destroyed || lost || !scene || !cam) throw new Error('The 3D view isn’t ready.');
      if (rjob) rjob.abort();
      opts = opts || {};
      const look = LOOKS[opts.look] || LOOKS.midday, v = viewNow(), walking = nav === 'walk' && !!walk;
      const asp = Math.max(.3, (cssW || 800) / Math.max(1, cssH || 600)), long = clamp(Math.round(opts.size || 1600), 64, 4096);
      let W = asp >= 1 ? long : Math.round(long * asp), H = asp >= 1 ? Math.round(long / asp) : long;
      const cap = Math.min(gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) || 2048, gl.getParameter(gl.MAX_TEXTURE_SIZE) || 2048, 4096);
      if (W > cap || H > cap) { const s = cap / Math.max(W, H); W = Math.floor(W * s); H = Math.floor(H * s); }
      const r0 = limits().r, near = walking ? 4 : clamp(cam.dist * .02, 1, 200), far = (walking ? 0 : cam.dist) + r0 * 8 + 5000;
      const target = clamp(Math.round(opts.passes || 64), 1, 4096), budget = opts.budget || 150000;
      const job = {W, H, look: opts.look || 'midday', passes: 0, target, done: false, stopped: false, aborted: false, t0: performance.now(), ms: 0};
      // ceilings, when you're standing in the rooms (the overview looks in from above, so it has none)
      const ceil = new Mesh();
      if (walking) {
        for (const r of model.rooms || []) { const hh = +r.ceiling > 0 ? +r.ceiling : (+model.defaultHeight || 250); if (Array.isArray(r.pts)) flat(ceil, r.pts, hh, C.ceiling); }
        for (let i = 4; i < ceil.v.length; i += 10) ceil.v[i] = -1;   // facing down
      }
      // the triangles light can bounce off or be blocked by, with their colours (window glass lets it through)
      const lin = c => Math.pow(clamp(c, 0, 1), 2.2) * ALBEDO;   // the view's colours are a little brighter than real paint and floors
      const lightCovers = (scene.covers || []).filter(c => c.fin.type !== 'graphic');   // a wall graphic lies flat on its wall: left out of what blocks and bounces light, so the wall behind its see-through parts stays lit
      let nT = scene.solid.count / 3 + ceil.count / 3; for (const c of lightCovers) nT += c.count / 3;
      const pos = new Float32Array(nT * 9), alb = new Float32Array(nT * 3); let t = 0;
      const take = (d, stride, count, col) => {
        for (let i = 0; i + 2 < count; i += 3, t++) {
          for (let k = 0; k < 3; k++) { const s = (i + k) * stride; pos[t * 9 + k * 3] = d[s]; pos[t * 9 + k * 3 + 1] = d[s + 1]; pos[t * 9 + k * 3 + 2] = d[s + 2]; }
          const c = col(i * stride); alb[t * 3] = c[0]; alb[t * 3 + 1] = c[1]; alb[t * 3 + 2] = c[2];
        }
      };
      const sd = scene.solid.data;
      const gnd = C.renderGround.map(lin);
      take(sd, 10, scene.solid.count, s => sd[s + 1] < .3 && sd[s + 11] < .3 && sd[s + 21] < .3 && sd[s + 4] > .9 ? gnd : [lin((sd[s + 6] + sd[s + 16] + sd[s + 26]) / 3), lin((sd[s + 7] + sd[s + 17] + sd[s + 27]) / 3), lin((sd[s + 8] + sd[s + 18] + sd[s + 28]) / 3)]);
      if (ceil.count) { const cd = new Float32Array(ceil.v); take(cd, 10, ceil.count, () => C.ceiling.map(lin)); }
      for (const c of lightCovers) {
        const f1 = hex(c.fin.col || '#cccccc').map(lin), f2 = hex(c.fin.col2 || c.fin.col || '#cccccc').map(lin), d = c.data;
        take(d, 12, c.count, s => (d[s + 8] === 1 || d[s + 8] === 3 ? f2 : f1));
      }
      // the room lights: one for about every 14 m² of floor, just under the ceiling
      const lamps = [];
      if (look.lamps > 0) for (const r of model.rooms || []) {
        const pts = (r.pts || []).filter(p => p && isFinite(p.x) && isFinite(p.y)); if (pts.length < 3) continue;
        const hh = (+r.ceiling > 0 ? +r.ceiling : (+model.defaultHeight || 250)) - LAMP_DROP, A = Math.abs(area2(pts)) / 2;
        const ins = (x, y) => { let c = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) if ((pts[i].y > y) !== (pts[j].y > y) && x < (pts[j].x - pts[i].x) * (y - pts[i].y) / (pts[j].y - pts[i].y) + pts[i].x) c = !c; return c; };
        const n = Math.max(1, Math.round(A / 140000)), sp = Math.sqrt(A / n);
        let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity; for (const p of pts) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
        const here = [];
        for (let y = y0 + sp / 2; y < y1; y += sp) for (let x = x0 + sp / 2; x < x1; x += sp) if (ins(x, y)) here.push([x, y]);
        if (!here.length) { const l = r.label && isFinite(r.label.x) ? [r.label.x, r.label.y] : [(x0 + x1) / 2, (y0 + y1) / 2]; if (ins(l[0], l[1])) here.push(l); }
        for (const [x, y] of here) lamps.push(x, hh, y, look.lampC[0] * look.lamps * LAMP_I, look.lampC[1] * look.lamps * LAMP_I, look.lampC[2] * look.lamps * LAMP_I, 9, LAMP_DROP);
      }
      if (look.lamps > 0) for (const it of model.items || []) {   // floor lamps, from just inside their shades (so the light goes out of the mouth)
        if (it.type !== 'floorlamp' || !(it.w > 0 && it.h > 0) || !isFinite(it.x) || !isFinite(it.y)) continue;
        const s = lampShape(+it.w, +it.h, Math.max(40, hgt(it, 151))), L = s.light, rr = (+it.rot || 0) * Math.PI / 180, fl = it.flip ? -1 : 1, cs = Math.cos(rr), sn = Math.sin(rr), I = LAMP_I * 1.3 * look.lamps;   // its light goes out through the mouth only, so it's brighter there
        lamps.push(it.x + L[0] * fl * cs - L[1] * sn, L[2], it.y + L[0] * fl * sn + L[1] * cs, look.lampC[0] * I, look.lampC[1] * I, look.lampC[2] * I, 1.6, -1e4);
      }
      if (look.lamps > 0) for (const it of model.items || []) {   // table lamps, from the middle of the bulb (a 260 lumen one: dimmer than a room light)
        if (it.type !== 'markfrost' || !(it.w > 0 && it.h > 0) || !isFinite(it.x) || !isFinite(it.y)) continue;
        const I = LAMP_I * .4 * look.lamps, z = (Number.isFinite(+it.base) ? +it.base : 0) + 20.3 * hgt(it, 26) / 26;
        lamps.push(it.x, z, it.y, look.lampC[0] * I, look.lampC[1] * I, look.lampC[2] * I, 1.5, -1e4);
      }
      job.lamps = lamps.length / 8;
      // the sun and sky
      // where the camera is, for the workers to point a ray through each pixel
      const e = v.e, f0 = [v.t[0] - e[0], v.t[1] - e[1], v.t[2] - e[2]], fl = Math.hypot(...f0) || 1, fw = f0.map(x => x / fl);
      let rt = [-fw[2], 0, fw[0]]; const rl = Math.hypot(...rt); rt = rl > 1e-9 ? rt.map(x => x / rl) : [1, 0, 0];
      const up = [rt[1] * fw[2] - rt[2] * fw[1], rt[2] * fw[0] - rt[0] * fw[2], rt[0] * fw[1] - rt[1] * fw[0]], ty = Math.tan(v.fov / 2), tx = ty * W / H;
      const camBase = {ex: e[0], ey: e[1], ez: e[2], fx: fw[0], fy: fw[1], fz: fw[2], rx: rt[0], ry: rt[1], rz: rt[2], ux: up[0], uy: up[1], uz: up[2], tx, ty, far};
      // the sun: plans have no north, so it's placed for the picture, to one side of the way you're looking and a little behind
      const el = look.sun ? look.sun[0] * Math.PI / 180 : 0, rel = look.sun ? look.sun[1] * Math.PI / 180 : 0;
      const fh = [rt[2], -rt[0]];   // straight ahead, along the ground
      const hx = Math.cos(rel) * fh[0] + Math.sin(rel) * rt[0], hz = Math.cos(rel) * fh[1] + Math.sin(rel) * rt[2];
      const sx = hx * Math.cos(el), sy = Math.sin(el), sz = hz * Math.cos(el);
      const sun = look.sun ? look.sunC.map(c => c * look.sunI) : [0, 0, 0], zen = look.zen.map(c => c * look.skyI), hor = look.hor.map(c => c * look.skyI);
      const ga = gnd;   // the same as the ground that's drawn, so the two meet without a seam
      const skyAvg = [0, 1, 2].map(i => (zen[i] * .4 + hor[i] * .6));
      const gr = [0, 1, 2].map(i => ga[i] / Math.PI * (sun[i] * Math.max(0, sy) + (zen[i] + hor[i]) / 2 * Math.PI));
      const sky = {sa: skyAvg, further: FURTHER, portals: look.sun ? 1 : 0, on: !!look.sun, sx, sy, sz, cr: sun[0], cg: sun[1], cb: sun[2], zr: zen[0], zg: zen[1], zb: zen[2], hr: hor[0], hg: hor[1], hb: hor[2],
        gr: gr[0], gg: gr[1], gb: gr[2], ga, cosDisk: Math.cos(.012), tanDisk: Math.tan(.012), diskL: 60, amb: skyAvg.map(c => c * .35 + look.lamps * .02),
        lampL: look.lampC.map(c => c * look.lamps * 14), maxL: 2 + (look.sun ? look.sunI : 0) + look.lamps * 4};
      // the buffers each pass is drawn into
      const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const rb = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, rb); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_STENCIL, W, H);
      const fbo = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_STENCIL_ATTACHMENT, gl.RENDERBUFFER, rb);
      const okFB = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.bindTexture(gl.TEXTURE_2D, null); gl.bindRenderbuffer(gl.RENDERBUFFER, null);
      let ceilBuf = null;
      if (ceil.count) { ceilBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, ceilBuf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(ceil.v), gl.STATIC_DRAW); }
      const freeGL = () => { if (!lost) { gl.deleteFramebuffer(fbo); gl.deleteRenderbuffer(rb); gl.deleteTexture(tex); if (ceilBuf) gl.deleteBuffer(ceilBuf); } };
      if (!okFB) { freeGL(); throw new Error('This browser can’t draw the picture off screen.'); }
      const view0 = mul(perspective(v.fov, W / H, near, far), lookAt(v.e, v.t, [0, 1, 0]));
      function gpass(jx, jy) {   // one jittered look at the scene: colour (and gloss), normal, distance, glass
        const T = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -2 * jx / W, -2 * jy / H, 0, 1]), mvp = mul(T, view0), out = {};
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.viewport(0, 0, W, H); gl.disable(gl.BLEND); gl.depthMask(true); gl.colorMask(true, true, true, true);
        const bind = b => {
          gl.bindBuffer(gl.ARRAY_BUFFER, b);
          gl.enableVertexAttribArray(loc.P); gl.vertexAttribPointer(loc.P, 3, gl.FLOAT, false, 40, 0);
          gl.enableVertexAttribArray(loc.N); gl.vertexAttribPointer(loc.N, 3, gl.FLOAT, false, 40, 12);
          gl.enableVertexAttribArray(loc.C); gl.vertexAttribPointer(loc.C, 4, gl.FLOAT, false, 40, 24);
        };
        const opaque = mode => {
          gl.useProgram(prog); gl.uniformMatrix4fv(loc.M, false, mvp); gl.uniform3fv(loc.L, LIGHT); gl.uniform1f(loc.A, 0); gl.uniform1f(loc.F, 0);
          gl.uniform1f(loc.O, mode); gl.uniform3fv(loc.E, v.e); gl.uniform1f(loc.Far, far); gl.uniform3fv(loc.Gr, C.renderGround.slice(0, 3));
          if (bufs.solid) { bind(bufs.solid); gl.drawArrays(gl.TRIANGLES, 0, scene.solid.count); }
          if (ceilBuf) { bind(ceilBuf); gl.drawArrays(gl.TRIANGLES, 0, ceil.count); }
          if (pp && coverBufs.length) drawCovers(gl, pp, coverBufs, {mvp, light: LIGHT, amb: 0, eye: v.e, px: 2 * Math.tan(v.fov / 2) / H, out: mode, far});
          gl.useProgram(prog);
        };
        const read = () => { const a = new Uint8Array(W * H * 4); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, a); return a; };
        for (const [k, mode] of [['alb', 1], ['nrm', 2], ['dist', 3]]) { gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); opaque(mode); out[k] = read(); }
        gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        gl.colorMask(false, false, false, false); opaque(1); gl.colorMask(true, true, true, true);
        if (bufs.glass) { gl.depthMask(false); gl.uniform1f(loc.O, 4); bind(bufs.glass); gl.drawArrays(gl.TRIANGLES, 0, scene.glass.count); gl.depthMask(true); }
        out.gls = read();
        gl.uniform1f(loc.O, 0); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, canvas.width, canvas.height);
        requestDraw();
        return out;
      }
      // what gets added up, pass after pass
      const n3 = W * H * 3, accA = new Float32Array(n3), accI = new Float32Array(n3), accJ = new Float32Array(n3), accS = new Float32Array(n3), accQ = new Float32Array(n3);   // I: straight light, J: bounced, S: on top, Q: squared brightness of each, for how noisy each pixel is
      let g0 = null, den = null, denAt = 0, denBusy = false, expo = 0, wb = [1, 1, 1];
      const out = document.createElement('canvas'); out.width = W; out.height = H; out.className = 'v3drender';
      const ctx2 = out.getContext('2d'), img = ctx2.createImageData(W, H);
      // light to screen: a little more contrast around the middle, a filmic curve that rolls off the highlights, then sRGB
      const LUT = new Uint8ClampedArray(65537);
      for (let i = 0; i <= 65536; i++) {
        let L = i / 8192; L = .18 * Math.pow(L / .18, 1.12); L = (L * (2.51 * L + .03)) / (L * (2.43 * L + .59) + .14); L = clamp(L, 0, 1);
        LUT[i] = Math.round(255 * (L <= .0031308 ? 12.92 * L : 1.055 * Math.pow(L, 1 / 2.4) - .055));
      }
      function show() {
        const n = Math.max(1, job.passes), D = den && denAt > 0 ? den : null, d = img.data;
        const px = (q, c) => D ? accA[q + c] / n * (D[q * 3 + c] + D[q * 3 + 3 + c]) + D[q * 3 + 6 + c] : (accA[q + c] * (accI[q + c] + accJ[q + c]) / n + accS[q + c]) / n;   // q is pixel*3
        if (!job.final || !expo) {   // exposure: from the average brightness of what's in the picture (in logs, so a bright window doesn't darken everything)
          let s = 0, c = 0, lr = 0, lg = 0, lb = 0; const hist = new Uint32Array(256);   // in 1/8ths of a stop, from 2^-24
          for (let i = 0; i < W * H; i += 5) {
            const q = i * 3; if (accA[q] + accA[q + 1] + accA[q + 2] <= 0) continue;   // what's in the plan, not the sky or the far ground
            const y = .2126 * px(q, 0) + .7152 * px(q, 1) + .0722 * px(q, 2); if (y > 1e-6) { const l = Math.log(y); s += l; c++; hist[clamp(Math.floor((l / Math.LN2 + 24) * 8), 0, 255)]++; }
            if (D) { lr += D[q * 3] + D[q * 3 + 3]; lg += D[q * 3 + 1] + D[q * 3 + 4]; lb += D[q * 3 + 2] + D[q * 3 + 5]; } else { lr += accI[q] + accJ[q]; lg += accI[q + 1] + accJ[q + 1]; lb += accI[q + 2] + accJ[q + 2]; }
          }
          // white balance, as a camera would, but only partly, so mornings stay warm and lamplight cosy
          const ly = .2126 * lr + .7152 * lg + .0722 * lb;
          if (ly > 0 && lr > 0 && lg > 0 && lb > 0) { wb = [lr, lg, lb].map(v => Math.pow(ly / v, look.wb)); const wy = .2126 * wb[0] + .7152 * wb[1] + .0722 * wb[2]; wb = wb.map(v => v / wy); }
          let p97 = 0; for (let k = 255, a = 0; k >= 0; k--) { a += hist[k]; if (a >= c * .03) { p97 = Math.pow(2, (k + .5) / 8 - 24); break; } }
          let ex = c ? look.key / Math.exp(s / c) : 1; if (p97 > 0) ex = Math.min(ex, 1.8 / p97);   // 1.8 comes out just short of white
          const nx = clamp(isFinite(ex) ? ex : 1, .02, 200); job.tone = {key: c ? look.key / Math.exp(s / c) : 0, cap: p97 > 0 ? 1.8 / p97 : 0, avg: c ? Math.exp(s / c) : 0, p97, wb};
          expo = expo ? expo + (nx - expo) * (job.passes < 6 ? 1 : .35) : nx;
        }
        for (let y = 0; y < H; y++) {
          const src = (H - 1 - y) * W;   // drawn bottom up, shown top down
          for (let x = 0; x < W; x++) {
            const i = src + x, q = i * 3, o = (y * W + x) * 4;
            const r = LUT[Math.min(65536, Math.max(0, px(q, 0) * expo * wb[0] * 8192 | 0))], g = LUT[Math.min(65536, Math.max(0, px(q, 1) * expo * wb[1] * 8192 | 0))], b = LUT[Math.min(65536, Math.max(0, px(q, 2) * expo * wb[2] * 8192 | 0))];
            const yy = .299 * r + .587 * g + .114 * b;   // and colours a touch richer
            d[o] = yy + (r - yy) * 1.08; d[o + 1] = yy + (g - yy) * 1.08; d[o + 2] = yy + (b - yy) * 1.08; d[o + 3] = 255;
          }
        }
        ctx2.putImageData(img, 0, 0);
      }
      // the workers
      const nW = Math.min(clamp((navigator.hardwareConcurrency || 4) - 1, 1, opts.workers || 8), Math.max(1, Math.floor(7e8 / Math.max(1, nT * 160))));   // each worker keeps its own copy of the scene
      const workers = [], idle = [];
      let ready = 0, failedW = false, seq = 0;
      const queue = [], pending = new Map();
      let bands = 0, bandsDone = 0;
      const ROWS = Math.max(4, Math.ceil(H / (nW * 6)));
      const sceneMsg = () => ({type: 'scene', pos, alb, lights: new Float32Array(lamps), portals: scene.portals || new Float32Array(0), sky});
      function startWorkers() {
        for (let i = 0; i < nW; i++) {
          let w = opts.inline ? null : makeWorker();
          if (!w) w = inlineWorker();
          w.onmessage = ev => onMsg(w, ev.data);
          w.onerror = ev => { if (ev && ev.preventDefault) ev.preventDefault(); onFail(new Error((ev && ev.message) || 'A render worker stopped.')); };
          workers.push(w);
          w.postMessage(sceneMsg());
        }
      }
      function onFail(err) {
        if (job.done || job.aborted || failedW) return; failedW = true;
        finish(); try { opts.onError && opts.onError(err); } catch (_) {}
      }
      function onMsg(w, m) {
        if (job.aborted) return;
        if (m.type === 'error') { onFail(new Error(m.message)); return; }
        if (m.type === 'ready') { ready++; idle.push(w); if (ready === workers.length) nextPass(); else pump(); return; }
        if (m.type === 'done') {
          const p = pending.get(m.id); pending.delete(m.id); idle.push(w);
          if (p && p.pass === job.passes && !job.stopped) {
            const o = m.out, base = m.y0 * W * 3;
            for (let i = 0, k = base; i < o.length; i += 9, k += 3) {
              accI[k] += o[i]; accI[k + 1] += o[i + 1]; accI[k + 2] += o[i + 2]; accJ[k] += o[i + 3]; accJ[k + 1] += o[i + 4]; accJ[k + 2] += o[i + 5]; accS[k] += o[i + 6]; accS[k + 1] += o[i + 7]; accS[k + 2] += o[i + 8];
              for (let c = 0; c < 3; c++) { const l = .2126 * o[i + c * 3] + .7152 * o[i + c * 3 + 1] + .0722 * o[i + c * 3 + 2]; accQ[k + c] += l * l; }
            }
            if (++bandsDone === bands) passDone();
          }
          pump(); return;
        }
        if (m.type === 'denoised') {
          idle.push(w); denBusy = false;
          if (m.id === 'final') { den = m.out; denAt = job.passes; job.denoised = true; show(); end(); return; }
          if (!job.done) { den = m.out; denAt = job.passes; show(); }
          pump();
        }
      }
      function pump() {
        while (idle.length && queue.length && !job.stopped) {
          const w = idle.shift(), m = queue.shift();
          pending.set(m.id, m); w.postMessage(m);
        }
      }
      function nextPass() {
        if (job.stopped || job.aborted) return;
        const p = job.passes, jx = p ? (((p * .7548776662) % 1) - .5) : 0, jy = p ? (((p * .5698402910) % 1) - .5) : 0;   // spread over the pixel, the same each time
        let g;
        try { g = gpass(jx, jy); } catch (err) { onFail(err); return; }
        if (!g0) g0 = g;
        for (let i = 0, k = 0; i < W * H * 4; i += 4, k += 3) { accA[k] += lin(g.alb[i] / 255); accA[k + 1] += lin(g.alb[i + 1] / 255); accA[k + 2] += lin(g.alb[i + 2] / 255); }
        const cam1 = Object.assign({jx, jy}, camBase);
        bands = 0; bandsDone = 0;
        for (let y0 = 0; y0 < H; y0 += ROWS) {
          const y1 = Math.min(H, y0 + ROWS), a = y0 * W * 4, b = y1 * W * 4;
          queue.push({type: 'job', id: ++seq, pass: p, W, H, y0, y1, cam: cam1, alb: g.alb.slice(a, b), nrm: g.nrm.slice(a, b), dist: g.dist.slice(a, b), gls: g.gls.slice(a, b)});
          bands++;
        }
        pump();
      }
      function passDone() {
        job.passes++; job.ms = performance.now() - job.t0;
        if (!den || job.passes < 3) show();
        else if (job.passes % 2 === 0) show();
        try { opts.onProgress && opts.onProgress(info()); } catch (_) {}
        const n = job.passes;
        if (!denBusy && g0 && (n === 2 || n === 8 || n === 24 || (n > 24 && n % 32 === 24)) && n < job.target) denoiseNow(false);
        if (n >= job.target || job.ms > budget) { finish(); return; }
        nextPass();
      }
      function denoiseNow(final, w) {
        if (!w) w = idle.shift(); if (!w) return;
        const n = Math.max(1, job.passes), buf = new Float32Array(W * H * 9), vr = new Float32Array(n3);
        for (let i = 0, k = 0; i < n3; i += 3, k += 9) {
          for (let c = 0; c < 3; c++) { buf[k + c] = accI[i + c] / n; buf[k + 3 + c] = accJ[i + c] / n; buf[k + 6 + c] = accS[i + c] / n; }
          for (let c = 0; c < 3; c++) { const l = .2126 * buf[k + c * 3] + .7152 * buf[k + c * 3 + 1] + .0722 * buf[k + c * 3 + 2]; vr[i + c] = Math.max(0, accQ[i + c] / n - l * l) / n; }   // of the average so far
        }
        denBusy = true;
        w.postMessage({type: 'denoise', id: final ? 'final' : 'preview', W, H, n, buf, var: vr, nrm: g0.nrm, dist: g0.dist}, [buf.buffer, vr.buffer]);
      }
      function finish() {   // stop tracing; clean up the light once more and show the result
        if (job.stopped) return; job.stopped = true; queue.length = 0; freeGL();
        if (!job.passes || failedW || !g0) { end(); return; }
        for (const w of workers) if (w !== workers[0]) { try { w.terminate(); } catch (_) {} }
        idle.length = 0;
        try { denoiseNow(true, workers[0]); } catch (err) { show(); end(); }
      }
      function end() {
        if (job.done) return; job.done = true; job.final = true; job.ms = performance.now() - job.t0;
        for (const w of workers) { try { w.terminate(); } catch (_) {} }
        if (rjob === handle) rjob = null;
        try { opts.onDone && opts.onDone(info()); } catch (_) {}
      }
      const info = () => ({passes: job.passes, target: job.target, ms: Math.round(job.ms), done: job.done, stopped: job.stopped, denoised: !!job.denoised, W, H, workers: workers.length, lamps: job.lamps, triangles: nT, look: job.look});
      const handle = {
        canvas: out, get info() { return info(); },
        stop() { if (!job.stopped) finish(); },   // stop where it is, and finish the picture
        fail(err) { try { opts.onError && opts.onError(err); } catch (_) {} },
        abort() { if (job.done) return; job.aborted = true; job.stopped = true; queue.length = 0; for (const w of workers) { try { w.terminate(); } catch (_) {} } freeGL(); job.done = true; if (rjob === handle) rjob = null; },
        png() { return out.toDataURL('image/png'); },
        blob() { return new Promise(res => out.toBlob(res, 'image/png')); },
        debug: {sample(x, y) { const q = ((H - 1 - y) * W + x) * 3, n = Math.max(1, job.passes); return {alb: [accA[q] / n, accA[q + 1] / n, accA[q + 2] / n], irr: [(accI[q] + accJ[q]) / n, (accI[q + 1] + accJ[q + 1]) / n, (accI[q + 2] + accJ[q + 2]) / n], add: [accS[q] / n, accS[q + 1] / n, accS[q + 2] / n]}; },
          gbuffer: () => g0, camera: camBase, layers(x, y) { const q = ((H - 1 - y) * W + x) * 3, n = Math.max(1, job.passes); return {direct: [accI[q] / n, accI[q + 1] / n, accI[q + 2] / n], bounced: [accJ[q] / n, accJ[q + 1] / n, accJ[q + 2] / n]}; }, get tone() { return Object.assign({expo}, job.tone); }},
      };
      rjob = handle;
      show();
      startWorkers();
      return handle;
    }

    function destroyInternal() {
      if (destroyed) return;
      if (rjob) { try { rjob.abort(); } catch (_) {} rjob = null; }   // a render in progress stops with the view
      if (hoverRaf) cancelAnimationFrame(hoverRaf); hoverRaf = 0; painting = false; host.classList.remove('painting'); moving = false; host.classList.remove('moving'); drag3 = null; ghost = null;
      destroyed = true;
      if (raf) cancelAnimationFrame(raf); raf = 0;
      if (loopRaf) cancelAnimationFrame(loopRaf); loopRaf = 0; tween = null; fly = null; keys.clear();
      canvas.removeEventListener('pointerdown', onDown); canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp); canvas.removeEventListener('pointercancel', onUp); canvas.removeEventListener('pointerleave', onLeave);
      canvas.removeEventListener('wheel', onWheel); canvas.removeEventListener('contextmenu', onMenu);
      canvas.removeEventListener('gesturestart', onGestureStart); canvas.removeEventListener('gesturechange', onGestureChange); canvas.removeEventListener('gestureend', onGestureEnd);
      canvas.removeEventListener('webglcontextlost', onLost); canvas.removeEventListener('webglcontextrestored', onRestored);
      window.removeEventListener('keydown', onKey); window.removeEventListener('keyup', onKeyUp); window.removeEventListener('blur', onBlur);
      window.removeEventListener('resize', onResize);
      if (ro) ro.disconnect();
      try { if (!lost) { freeBuffers(); freeTextures(); if (prog) gl.deleteProgram(prog); if (pp) gl.deleteProgram(pp.p); } const ext = gl.getExtension('WEBGL_lose_context'); if (ext) ext.loseContext(); } catch (_) {}
      canvas.width = 1; canvas.height = 1; canvas.remove(); labelBox.remove(); spot.remove();
      counters.destroyed++; counters.contextsReleased++;
    }

    return {
      update(m) {
        if (destroyed) return;
        if (rjob) { const j = rjob; j.abort(); j.fail(new Error('The plan changed, so the render stopped.')); }   // a render works from the plan as it was when it started
        rebuild(m);
      },
      /* a photo-like picture of the current view, worked out over several passes: opts {look: 'morning' | 'midday' | 'evening' |
       * 'night', size (pixels on the long side), passes, budget (ms), onProgress, onDone, onError}; returns a handle with its canvas */
      render(opts) { return render(opts); },
      /* painting: while on, a click calls options.onPaintTap({x, y, hit, shift, alt}) and the pointer options.onPaintHover({x, y, hit});
       * hit is pick(x, y): {kind: 'wall' | 'floor' | 'other', p: [x, height, y], n} or null */
      setPainting(on) { setPainting(on); },
      get painting() { return painting; },
      pick(x, y) { return pickAt(x, y); },
      setHighlight(h) { if (!destroyed) setHighlight(h); },
      /* moving: while on, pressing on an object and dragging calls options.onMoveStart({id}) (true to go ahead), then
       * onMoveDrag({id, dx, dz, alt, shift}) -> {dx, dy, dz} (where to draw it, from where it was) as the pointer moves, and
       * onMoveEnd({id, commit}) when it's let go; then endMove(again) (again: it didn't move after all). A click calls
       * onMoveTap({x, y, hit, shift}); the pointer, onMoveHover({x, y, hit}). setMarks outlines objects. */
      setMoving(on) { if (!destroyed) setMoving(on); },
      get moving() { return moving; },
      setMarks(m) { marks = {hover: m && m.hover || null, sel: m && Array.isArray(m.sel) ? m.sel.slice() : []}; requestDraw(); },
      endMove(again) { if (!destroyed) endMove(again); },
      get dragging() { return drag3 ? {id: drag3.id, off: drag3.off.slice()} : null; },
      box(id) { return itemBox(id); },
      get rendering() { return rjob; },
      setOptions(p) { if (destroyed) return; Object.assign(o, p || {}); rebuild(model); },
      resetView() { if (destroyed) return; if (!exitWalk('fit')) { const from = viewNow(); cam = fitCam(); flyTo(from, orbitView(), 450); } },
      topView() { if (destroyed) return; if (!exitWalk('top')) { const from = viewNow(); cam = fitCam(0, 1.55); flyTo(from, orbitView(), 450); } },
      setMode(m) { return destroyed ? false : guard(setMode)(m); },
      get mode() { return nav; },
      getView() { return cam ? {nav, cam: {yaw: cam.yaw, pitch: cam.pitch, dist: cam.dist, t: cam.t.slice()}, saved: savedCam ? {yaw: savedCam.yaw, pitch: savedCam.pitch, dist: savedCam.dist, t: savedCam.t.slice()} : null, walk: walk ? Object.assign({}, walk) : null} : null; },
      /* PNG data URL of the current view, room names included; synchronous so a tap can share it */
      snapshot() {
        draw();
        const out = document.createElement('canvas'); out.width = canvas.width; out.height = canvas.height;
        const g = out.getContext('2d'); g.drawImage(canvas, 0, 0);
        if (o.labels) {
          const k = canvas.width / cssW; g.font = `650 ${Math.round(12.5 * k)}px ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif`;
          g.textAlign = 'center'; g.textBaseline = 'middle';
          for (const l of scene.labels) {
            const p = l.vis; if (!p) continue;   // the same names that are visible on screen
            const w = g.measureText(l.name).width + 14 * k, hh = 20 * k, x = p.x * k, y = p.y * k;
            g.fillStyle = 'rgba(255,255,255,.85)'; g.fillRect(x - w / 2, y - hh / 2, w, hh); g.fillStyle = '#24272b'; g.fillText(l.name, x, y + k);
          }
        }
        return out.toDataURL('image/png');
      },
      destroy() { destroyInternal(); },
      get camera() { return cam ? {yaw: cam.yaw, pitch: cam.pitch, dist: cam.dist, target: cam.t.slice(), mode: nav, walk: walk ? Object.assign({}, walk) : null} : null; },
      get destroyed() { return destroyed; },
      /* for tests and troubleshooting */
      stats() {
        return {patterns, panels: !!pp, covers: (scene.covers || []).map(c => ({type: c.fin.type, triangles: c.count / 3, picture: !!(coverBufs.find(b => b.fin === c.fin) || {}).tex})),
          coverFlat: !!scene.coverFlat, coverSkipped: scene.coverSkipped || 0, triangles: scene.solid.count / 3, glassTriangles: scene.glass.count / 3, shadeTriangles: scene.shade.count / 3, gridLines: scene.lines.count / 2, labels: scene.labels.length,
          skipped: scene.skipped, nonFinite: scene.nonFinite, empty: scene.empty, wallHeight: scene.H, heights: {min: scene.minH, max: scene.H}, box: Object.assign({}, scene.box),
          buildMs: Math.round(scene.buildMs * 10) / 10, canvas: [canvas.width, canvas.height], lost, mode: nav, blockers: blockers.length, busy: !!(tween || fly || keys.size)};
      },
      debug: {
        project(x, y, z) { draw(); return project(x, y, z); },
        groundAt(sx, sy, y = 0) { return planeAt(sx, sy, y, viewNow()); },
        collides(x, z) { return collides(x, z); },
        inRoom(x, z) { return inRoom(x, z); },
        place(w) { if (walk && w) { Object.assign(walk, w); draw(); } return walk ? Object.assign({}, walk) : null; },
        view(v) { if (v) { restore({cam: v}); draw(); } return cam ? {yaw: cam.yaw, pitch: cam.pitch, dist: cam.dist, t: cam.t.slice()} : null; },
        get busy() { return !!(tween || fly || keys.size); },
        get highlight() { return hl ? {triangles: hl.nf / 3, lines: hl.nl / 2} : null; },
        get marks() { return moving ? {hover: marks.hover, sel: marks.sel.slice()} : null; },
        get triangles() { return scene ? scene.solid.count / 3 : 0; },
      },
      renderNow() { draw(); },
      pixels(raw) {   // a summary of what's on screen (raw: and the pixels themselves, bottom row first)
        draw();
        const W = canvas.width, H = canvas.height, px = new Uint8Array(W * H * 4); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
        const bg = C.bg.map(v => Math.round(v * 255)); let changed = 0, dark = 0, light = 0;
        for (let i = 0; i < px.length; i += 4) {
          const r = px[i], g = px[i + 1], b = px[i + 2];
          if (Math.abs(r - bg[0]) + Math.abs(g - bg[1]) + Math.abs(b - bg[2]) > 24) changed++;
          const y = .3 * r + .59 * g + .11 * b; if (y < 70) dark++; else if (y > 238) light++;
        }
        const n = W * H; return Object.assign({w: W, h: H, changed: changed / n, dark: dark / n, light: light / n}, raw ? {data: px} : {});
      },
    };
  }

  window.FP3D = {api: API, create, swatch, counters, internals: {triangulate, prism, flat, buildScene, Mesh, area2, personParts, loft, surface, slabRings, makeKit, ITEM, panelFin, coverFace, buildCovers, PMesh, PTYPES, reliefMap, renderWorker, LOOKS}};
})();
