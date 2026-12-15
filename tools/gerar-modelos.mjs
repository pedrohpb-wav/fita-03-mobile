// ============================================================================
//  GERADOR DE MODELOS "ESCULPIDOS"
//
//  Pipeline (pra cada modelo):
//   1. as peças (cilindros, elipsoides, caixas) viram UM sólido: campo de distância
//      (SDF) com união suave, então as junções se fundem como argila;
//   2. ruído 3D de relevo é somado ao campo (calombos, rugas, amassados);
//   3. a superfície é extraída numa malha densa (Surface Nets);
//   4. a malha é simplificada por colapso de arestas com erro quádrico (QEM),
//      que tira polígono onde não faz falta e mantém a silhueta.
//
//  Rodar:  node tools/gerar-modelos.mjs
//  Saída:  public/models/gerados/*.json  (o jogo carrega sozinho)
// ============================================================================

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'models', 'gerados');

// --- matemática --------------------------------------------------------------

function compose(pos, rot) {
  const [x, y, z] = rot;
  const cx = Math.cos(x), sx = Math.sin(x), cy = Math.cos(y), sy = Math.sin(y), cz = Math.cos(z), sz = Math.sin(z);
  // Euler XYZ do three.js: R = Rx * Ry * Rz
  const r00 = cy * cz, r01 = -cy * sz, r02 = sy;
  const r10 = cx * sz + sx * sy * cz, r11 = cx * cz - sx * sy * sz, r12 = -sx * cy;
  const r20 = sx * sz - cx * sy * cz, r21 = sx * cz + cx * sy * sz, r22 = cx * cy;
  return [r00, r01, r02, pos[0], r10, r11, r12, pos[1], r20, r21, r22, pos[2]];
}
function mul(a, b) {
  const r = new Array(12);
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 4; j++) {
      r[i * 4 + j] = a[i * 4] * b[j] + a[i * 4 + 1] * b[4 + j] + a[i * 4 + 2] * b[8 + j] + (j === 3 ? a[i * 4 + 3] : 0);
    }
  }
  return r;
}
const apply = (m, p) => [
  m[0] * p[0] + m[1] * p[1] + m[2] * p[2] + m[3],
  m[4] * p[0] + m[5] * p[1] + m[6] * p[2] + m[7],
  m[8] * p[0] + m[9] * p[1] + m[10] * p[2] + m[11],
];
function rigidInv(m) {
  // transposta da rotação, translação invertida
  const r = [m[0], m[4], m[8], 0, m[1], m[5], m[9], 0, m[2], m[6], m[10], 0];
  const t = apply(r, [m[3], m[7], m[11]]);
  r[3] = -t[0]; r[7] = -t[1]; r[11] = -t[2];
  return r;
}
const I = compose([0, 0, 0], [0, 0, 0]);

function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

// --- construtor de peças -------------------------------------------------------

class Builder {
  constructor() { this.stack = [I]; this.prims = []; this.bones = {}; this.k = null; this.col = null; this.prio = 0; }
  get M() { return this.stack[this.stack.length - 1]; }
  push(pos = [0, 0, 0], rot = [0, 0, 0]) { this.stack.push(mul(this.M, compose(pos, rot))); }
  pop() { this.stack.pop(); }
  /** Registra um osso no ponto atual (pos/rot locais relativos ao pai). */
  bone(name, parent, pos, rot) { this.bones[name] = { name, parent, pos, rot }; }
  /** Membro pendurado pra baixo a partir da junta (cone arredondado). */
  limb(len, r1, r2, part) { this.seg([0, 0, 0], [0, -len, 0], r1, r2, part); }
  seg(a, b, r1, r2, part, op = 'add') {
    this.prims.push({ t: 'cone', a: apply(this.M, a), b: apply(this.M, b), r1, r2, part, op, k: this.k, col: this.col, prio: this.prio });
  }
  ell(pos, radii, part, rot = [0, 0, 0], op = 'add') {
    const m = mul(this.M, compose(pos, rot));
    this.prims.push({ t: 'ell', inv: rigidInv(m), c: [m[3], m[7], m[11]], r: radii, part, op, k: this.k, col: this.col, prio: this.prio });
  }
  /**
   * Sulco/emenda: corta uma faixa fina (meia-largura w) com profundidade d, só na casca
   * do sólido e só dentro do raio rho em volta do eixo y local. Ótimo pra emendas de molde.
   */
  groove(pos, rot, w, depth, rho) {
    const m = mul(this.M, compose(pos, rot));
    this.prims.push({ t: 'groove', inv: rigidInv(m), c: [m[3], m[7], m[11]], w, depth, rho, op: 'groove', part: null, k: null });
  }
  box(pos, size, part, round = 0.01, rot = [0, 0, 0], op = 'add') {
    const m = mul(this.M, compose(pos, rot));
    this.prims.push({ t: 'box', inv: rigidInv(m), c: [m[3], m[7], m[11]], h: size.map((s) => s / 2), round, part, op, k: this.k, col: this.col, prio: this.prio });
  }
}

// --- distâncias ----------------------------------------------------------------

function sdRoundCone(p, a, b, r1, r2) {
  // iq: cone arredondado entre a e b
  const ba = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const l2 = ba[0] * ba[0] + ba[1] * ba[1] + ba[2] * ba[2];
  const rr = r1 - r2;
  const a2 = l2 - rr * rr;
  const il2 = 1 / l2;
  const pa = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
  const y = pa[0] * ba[0] + pa[1] * ba[1] + pa[2] * ba[2];
  const z = y - l2;
  const xv = [pa[0] * l2 - ba[0] * y, pa[1] * l2 - ba[1] * y, pa[2] * l2 - ba[2] * y];
  const x2 = xv[0] * xv[0] + xv[1] * xv[1] + xv[2] * xv[2];
  const y2 = y * y * l2;
  const z2 = z * z * l2;
  const k = Math.sign(rr) * rr * rr * x2;
  if (Math.sign(z) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - r2;
  if (Math.sign(y) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - r1;
  return (Math.sqrt(x2 * a2 * il2) + y * rr) * il2 - r1;
}

function primDist(pr, p) {
  if (pr.t === 'cone') return sdRoundCone(p, pr.a, pr.b, pr.r1, pr.r2);
  const q = apply(pr.inv, p);
  if (pr.t === 'ell') {
    const r = pr.r;
    const k0 = Math.hypot(q[0] / r[0], q[1] / r[1], q[2] / r[2]);
    const k1 = Math.hypot(q[0] / (r[0] * r[0]), q[1] / (r[1] * r[1]), q[2] / (r[2] * r[2]));
    return k1 > 1e-9 ? (k0 * (k0 - 1)) / k1 : -Math.min(...r);
  }
  const h = pr.h, rd = pr.round;
  const dx = Math.abs(q[0]) - (h[0] - rd), dy = Math.abs(q[1]) - (h[1] - rd), dz = Math.abs(q[2]) - (h[2] - rd);
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0), Math.max(dz, 0)) + Math.min(Math.max(dx, dy, dz), 0) - rd;
}

function primBounds(pr) {
  if (pr.t === 'groove') return [0, 1, 2].map((i) => [pr.c[i] - pr.rho, pr.c[i] + pr.rho]);
  if (pr.t === 'cone') {
    const r = Math.max(pr.r1, pr.r2);
    return [0, 1, 2].map((i) => [Math.min(pr.a[i], pr.b[i]) - r, Math.max(pr.a[i], pr.b[i]) + r]);
  }
  const ext = pr.t === 'ell' ? Math.max(...pr.r) : Math.hypot(...pr.h);
  return [0, 1, 2].map((i) => [pr.c[i] - ext, pr.c[i] + ext]);
}
/** "Raio" típico da peça: o ruído é proporcional pra não destruir dedos finos. */
function primThickness(pr) {
  if (pr.t === 'cone') return Math.min(pr.r1, pr.r2);
  if (pr.t === 'ell') return Math.min(...pr.r);
  return Math.min(...pr.h);
}

const smin = (a, b, k) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
const smax = (a, b, k) => -smin(-a, -b, k);

// --- ruído 3D ------------------------------------------------------------------

function makeNoise(seed) {
  const perm = new Uint8Array(512);
  const vals = new Float32Array(256);
  const r = rng(seed);
  for (let i = 0; i < 256; i++) { perm[i] = i; vals[i] = r() * 2 - 1; }
  for (let i = 255; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [perm[i], perm[j]] = [perm[j], perm[i]]; }
  for (let i = 0; i < 256; i++) perm[i + 256] = perm[i];
  const h = (x, y, z) => vals[perm[perm[perm[x & 255] + (y & 255)] + (z & 255)]];
  const f = (t) => t * t * (3 - 2 * t);
  const n = (x, y, z) => {
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
    const xf = f(x - xi), yf = f(y - yi), zf = f(z - zi);
    const l = (a, b, t) => a + (b - a) * t;
    return l(
      l(l(h(xi, yi, zi), h(xi + 1, yi, zi), xf), l(h(xi, yi + 1, zi), h(xi + 1, yi + 1, zi), xf), yf),
      l(l(h(xi, yi, zi + 1), h(xi + 1, yi, zi + 1), xf), l(h(xi, yi + 1, zi + 1), h(xi + 1, yi + 1, zi + 1), xf), yf),
      zf,
    );
  };
  return (p, freq, oct) => {
    let s = 0, a = 1, fr = freq, norm = 0;
    for (let i = 0; i < oct; i++) { s += n(p[0] * fr, p[1] * fr, p[2] * fr) * a; norm += a; a *= 0.5; fr *= 2.03; }
    return s / norm;
  };
}

// --- campo + malha --------------------------------------------------------------

function buildField(prims, voxel, opts) {
  const noise = makeNoise(opts.seed);
  const margin = 0.04;
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  const pb = prims.map((p) => {
    const b = primBounds(p);
    for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], b[i][0]); hi[i] = Math.max(hi[i], b[i][1]); }
    return b;
  });
  for (let i = 0; i < 3; i++) { lo[i] -= margin; hi[i] += margin; }
  const n = [0, 1, 2].map((i) => Math.ceil((hi[i] - lo[i]) / voxel) + 1);
  const f = new Float32Array(n[0] * n[1] * n[2]);
  const reach = opts.blend + 0.02;
  const adds = prims.map((p, i) => [p, pb[i]]).filter(([p]) => p.op === 'add');
  const subs = prims.map((p, i) => [p, pb[i]]).filter(([p]) => p.op === 'sub');
  const grooves = prims.filter((p) => p.op === 'groove');
  const p = [0, 0, 0];
  for (let k = 0; k < n[2]; k++) {
    p[2] = lo[2] + k * voxel;
    for (let j = 0; j < n[1]; j++) {
      p[1] = lo[1] + j * voxel;
      for (let i = 0; i < n[0]; i++) {
        p[0] = lo[0] + i * voxel;
        let d = reach;
        let thick = 0.05;
        let best = Infinity;
        for (const [pr, b] of adds) {
          if (p[0] < b[0][0] - reach || p[0] > b[0][1] + reach || p[1] < b[1][0] - reach || p[1] > b[1][1] + reach || p[2] < b[2][0] - reach || p[2] > b[2][1] + reach) continue;
          const di = primDist(pr, p);
          if (di < best) { best = di; thick = primThickness(pr); }
          d = smin(d, di, pr.k ?? opts.blend);
        }
        for (const [pr, b] of subs) {
          if (p[0] < b[0][0] || p[0] > b[0][1] || p[1] < b[1][0] || p[1] > b[1][1] || p[2] < b[2][0] || p[2] > b[2][1]) continue;
          d = smax(d, -primDist(pr, p), pr.k ?? opts.blend * 0.5);
        }
        for (const g of grooves) {
          const q = apply(g.inv, p);
          if (Math.hypot(q[0], q[2]) > g.rho) continue;
          d = Math.max(d, Math.min(g.w - Math.abs(q[1]), d + g.depth));
        }
        // relevo: só perto da superfície (economiza tempo), proporcional à espessura
        if (Math.abs(d) < 0.04) {
          const amp = Math.min(1, thick / 0.035);
          d += amp * (opts.bump * noise(p, opts.bumpFreq, 3) + opts.wrinkle * noise(p, opts.wrinkleFreq, 2));
        }
        f[(k * n[1] + j) * n[0] + i] = d;
      }
    }
  }
  return { f, n, lo, voxel };
}

/** Surface Nets: um vértice por cubo que cruza a superfície, quads ligando vizinhos. */
function surfaceNets({ f, n, lo, voxel }) {
  const [nx, ny, nz] = n;
  const idx = (i, j, k) => (k * ny + j) * nx + i;
  const cube = new Int32Array((nx - 1) * (ny - 1) * (nz - 1)).fill(-1);
  const cidx = (i, j, k) => (k * (ny - 1) + j) * (nx - 1) + i;
  const pos = [];
  const corners = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
  const edges = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const v = new Float32Array(8);
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let mask = 0;
    for (let c = 0; c < 8; c++) {
      v[c] = f[idx(i + corners[c][0], j + corners[c][1], k + corners[c][2])];
      if (v[c] < 0) mask |= 1 << c;
    }
    if (mask === 0 || mask === 255) continue;
    let sx = 0, sy = 0, sz = 0, cnt = 0;
    for (const [a, b] of edges) {
      if ((v[a] < 0) === (v[b] < 0)) continue;
      const t = v[a] / (v[a] - v[b]);
      sx += corners[a][0] + (corners[b][0] - corners[a][0]) * t;
      sy += corners[a][1] + (corners[b][1] - corners[a][1]) * t;
      sz += corners[a][2] + (corners[b][2] - corners[a][2]) * t;
      cnt++;
    }
    cube[cidx(i, j, k)] = pos.length / 3;
    pos.push(lo[0] + (i + sx / cnt) * voxel, lo[1] + (j + sy / cnt) * voxel, lo[2] + (k + sz / cnt) * voxel);
  }
  const tris = [];
  const quad = (a, b, c, d, flip) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) tris.push(a, c, b, a, d, c);
    else tris.push(a, b, c, a, c, d);
  };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const s0 = f[idx(i, j, k)] < 0;
    if (s0 !== (f[idx(i + 1, j, k)] < 0)) // aresta em x
      quad(cube[cidx(i, j - 1, k - 1)], cube[cidx(i, j, k - 1)], cube[cidx(i, j, k)], cube[cidx(i, j - 1, k)], !s0);
    if (s0 !== (f[idx(i, j + 1, k)] < 0)) // aresta em y
      quad(cube[cidx(i - 1, j, k - 1)], cube[cidx(i - 1, j, k)], cube[cidx(i, j, k)], cube[cidx(i, j, k - 1)], !s0);
    if (s0 !== (f[idx(i, j, k + 1)] < 0)) // aresta em z
      quad(cube[cidx(i - 1, j - 1, k)], cube[cidx(i, j - 1, k)], cube[cidx(i, j, k)], cube[cidx(i - 1, j, k)], !s0);
  }
  return { pos: Float64Array.from(pos), tris: Int32Array.from(tris) };
}

/** Garante que todo triângulo aponta pra fora (pelo gradiente do campo). */
/** Lê o campo de distância em qualquer ponto (trilinear). */
function fieldSampler({ f, n, lo, voxel }) {
  const [nx, ny, nz] = n;
  return (x, y, z) => {
    const gx = Math.min(Math.max((x - lo[0]) / voxel, 0), nx - 1.001);
    const gy = Math.min(Math.max((y - lo[1]) / voxel, 0), ny - 1.001);
    const gz = Math.min(Math.max((z - lo[2]) / voxel, 0), nz - 1.001);
    const i = Math.floor(gx), j = Math.floor(gy), k = Math.floor(gz);
    const fx = gx - i, fy = gy - j, fz = gz - k;
    const at = (a, b, c) => f[((k + c) * ny + (j + b)) * nx + (i + a)];
    const l = (a, b, t) => a + (b - a) * t;
    return l(l(l(at(0, 0, 0), at(1, 0, 0), fx), l(at(0, 1, 0), at(1, 1, 0), fx), fy),
      l(l(at(0, 0, 1), at(1, 0, 1), fx), l(at(0, 1, 1), at(1, 1, 1), fx), fy), fz);
  };
}

/**
 * Oclusão ambiente por vértice, a partir do próprio campo de distância: anda pela
 * normal e vê o quanto o sólido "chega perto". Dobra, axila, entre os dedos, gola,
 * órbita do olho... ficam escuras. É o que tira a cara de massinha.
 */
function bakeAO(pos, tris, field, steps = [0.008, 0.016, 0.032, 0.064, 0.11]) {
  const sample = fieldSampler(field);
  const nv = pos.length / 3;
  const nrm = new Float64Array(nv * 3);
  for (let t = 0; t < tris.length; t += 3) {
    const a = tris[t] * 3, b = tris[t + 1] * 3, c = tris[t + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const v of [a, b, c]) { nrm[v] += nx; nrm[v + 1] += ny; nrm[v + 2] += nz; }
  }
  const ao = new Float64Array(nv);
  for (let v = 0; v < nv; v++) {
    const l = Math.hypot(nrm[v * 3], nrm[v * 3 + 1], nrm[v * 3 + 2]) || 1;
    const nx = nrm[v * 3] / l, ny = nrm[v * 3 + 1] / l, nz = nrm[v * 3 + 2] / l;
    let occ = 0, wsum = 0;
    steps.forEach((d, i) => {
      const w = 1 / (i + 1);
      const sd = sample(pos[v * 3] + nx * d, pos[v * 3 + 1] + ny * d, pos[v * 3 + 2] + nz * d);
      occ += w * Math.max(0, (d - sd) / d);
      wsum += w;
    });
    ao[v] = Math.min(1, Math.max(0, 1 - (occ / wsum) * 1.6));
  }
  return ao;
}

function orient(mesh, { f, n, lo, voxel }) {
  const [nx, ny, nz] = n;
  const sample = (x, y, z) => {
    const gx = Math.min(Math.max((x - lo[0]) / voxel, 0), nx - 1.001);
    const gy = Math.min(Math.max((y - lo[1]) / voxel, 0), ny - 1.001);
    const gz = Math.min(Math.max((z - lo[2]) / voxel, 0), nz - 1.001);
    const i = Math.floor(gx), j = Math.floor(gy), k = Math.floor(gz);
    const fx = gx - i, fy = gy - j, fz = gz - k;
    const at = (a, b, c) => f[((k + c) * ny + (j + b)) * nx + (i + a)];
    const l = (a, b, t) => a + (b - a) * t;
    return l(l(l(at(0, 0, 0), at(1, 0, 0), fx), l(at(0, 1, 0), at(1, 1, 0), fx), fy),
      l(l(at(0, 0, 1), at(1, 0, 1), fx), l(at(0, 1, 1), at(1, 1, 1), fx), fy), fz);
  };
  const P = mesh.pos, T = mesh.tris;
  let flipped = 0;
  for (let t = 0; t < T.length; t += 3) {
    const a = T[t] * 3, b = T[t + 1] * 3, c = T[t + 2] * 3;
    const cx = (P[a] + P[b] + P[c]) / 3, cy = (P[a + 1] + P[b + 1] + P[c + 1]) / 3, cz = (P[a + 2] + P[b + 2] + P[c + 2]) / 3;
    const h = voxel;
    const gx = sample(cx + h, cy, cz) - sample(cx - h, cy, cz);
    const gy = sample(cx, cy + h, cz) - sample(cx, cy - h, cz);
    const gz = sample(cx, cy, cz + h) - sample(cx, cy, cz - h);
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
    const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    const nxv = uy * vz - uz * vy, nyv = uz * vx - ux * vz, nzv = ux * vy - uy * vx;
    if (nxv * gx + nyv * gy + nzv * gz < 0) { const tmp = T[t + 1]; T[t + 1] = T[t + 2]; T[t + 2] = tmp; flipped++; }
  }
  return flipped;
}

/** Suavização Taubin: alisa os degraus da malha sem encolher o modelo. */
function taubin(mesh, iterations = 6, lambda = 0.5, mu = -0.53) {
  const P = mesh.pos, T = mesh.tris;
  const nv = P.length / 3;
  const nb = Array.from({ length: nv }, () => new Set());
  for (let t = 0; t < T.length; t += 3) {
    const a = T[t], b = T[t + 1], c = T[t + 2];
    nb[a].add(b); nb[a].add(c); nb[b].add(a); nb[b].add(c); nb[c].add(a); nb[c].add(b);
  }
  const adj = nb.map((s) => Int32Array.from(s));
  const tmp = new Float64Array(P.length);
  const step = (f) => {
    for (let v = 0; v < nv; v++) {
      const n = adj[v];
      if (!n.length) { tmp[v * 3] = P[v * 3]; tmp[v * 3 + 1] = P[v * 3 + 1]; tmp[v * 3 + 2] = P[v * 3 + 2]; continue; }
      let x = 0, y = 0, z = 0;
      for (const u of n) { x += P[u * 3]; y += P[u * 3 + 1]; z += P[u * 3 + 2]; }
      x /= n.length; y /= n.length; z /= n.length;
      tmp[v * 3] = P[v * 3] + f * (x - P[v * 3]);
      tmp[v * 3 + 1] = P[v * 3 + 1] + f * (y - P[v * 3 + 1]);
      tmp[v * 3 + 2] = P[v * 3 + 2] + f * (z - P[v * 3 + 2]);
    }
    P.set(tmp);
  };
  for (let i = 0; i < iterations; i++) { step(lambda); step(mu); }
}

// --- simplificação QEM (Garland & Heckbert) ------------------------------------

class Heap {
  constructor() { this.a = []; }
  push(x) { const a = this.a; a.push(x); let i = a.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (a[p].c <= a[i].c) break; [a[p], a[i]] = [a[i], a[p]]; i = p; } }
  pop() {
    const a = this.a; const top = a[0]; const last = a.pop();
    if (a.length) { a[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < a.length && a[l].c < a[m].c) m = l; if (r < a.length && a[r].c < a[m].c) m = r; if (m === i) break; [a[m], a[i]] = [a[i], a[m]]; i = m; } }
    return top;
  }
  get size() { return this.a.length; }
}

function simplify({ pos, tris }, targetTris) {
  const nv = pos.length / 3;
  const nf = tris.length / 3;
  const P = Float64Array.from(pos);
  const F = Int32Array.from(tris);
  const faceAlive = new Uint8Array(nf).fill(1);
  const vAlive = new Uint8Array(nv).fill(1);
  const ver = new Uint32Array(nv);
  const vf = Array.from({ length: nv }, () => []);
  for (let t = 0; t < nf; t++) for (let c = 0; c < 3; c++) vf[F[t * 3 + c]].push(t);
  const Q = new Float64Array(nv * 10);
  const normal = (t, out) => {
    const a = F[t * 3] * 3, b = F[t * 3 + 1] * 3, c = F[t * 3 + 2] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
    const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    out[0] = uy * vz - uz * vy; out[1] = uz * vx - ux * vz; out[2] = ux * vy - uy * vx;
    const l = Math.hypot(out[0], out[1], out[2]);
    return l;
  };
  const nrm = [0, 0, 0];
  for (let t = 0; t < nf; t++) {
    const l = normal(t, nrm);
    if (l < 1e-12) continue;
    const a = nrm[0] / l, b = nrm[1] / l, c = nrm[2] / l;
    const p0 = F[t * 3] * 3;
    const d = -(a * P[p0] + b * P[p0 + 1] + c * P[p0 + 2]);
    const w = l * 0.5; // pondera pela área
    const q = [a * a, a * b, a * c, a * d, b * b, b * c, b * d, c * c, c * d, d * d];
    for (let k = 0; k < 3; k++) { const v = F[t * 3 + k]; for (let m = 0; m < 10; m++) Q[v * 10 + m] += q[m] * w; }
  }
  const qerr = (q, x, y, z) =>
    q[0] * x * x + 2 * q[1] * x * y + 2 * q[2] * x * z + 2 * q[3] * x + q[4] * y * y + 2 * q[5] * y * z + 2 * q[6] * y + q[7] * z * z + 2 * q[8] * z + q[9];
  const qs = new Float64Array(10);
  const best = (i, j) => {
    for (let m = 0; m < 10; m++) qs[m] = Q[i * 10 + m] + Q[j * 10 + m];
    // tenta a posição ótima resolvendo o sistema 3x3
    const a = qs[0], b = qs[1], c = qs[2], d = qs[4], e = qs[5], g = qs[7];
    const det = a * (d * g - e * e) - b * (b * g - e * c) + c * (b * e - d * c);
    const cands = [];
    if (Math.abs(det) > 1e-12) {
      const bx = -qs[3], by = -qs[6], bz = -qs[8];
      const x = (bx * (d * g - e * e) - b * (by * g - e * bz) + c * (by * e - d * bz)) / det;
      const y = (a * (by * g - e * bz) - bx * (b * g - e * c) + c * (b * bz - by * c)) / det;
      const z = (a * (d * bz - by * e) - b * (b * bz - by * c) + bx * (b * e - d * c)) / det;
      // só aceita se ficar perto da aresta (evita espinhos)
      const mx = (P[i * 3] + P[j * 3]) / 2, my = (P[i * 3 + 1] + P[j * 3 + 1]) / 2, mz = (P[i * 3 + 2] + P[j * 3 + 2]) / 2;
      const el = Math.hypot(P[i * 3] - P[j * 3], P[i * 3 + 1] - P[j * 3 + 1], P[i * 3 + 2] - P[j * 3 + 2]);
      if (Math.hypot(x - mx, y - my, z - mz) < el * 1.5) cands.push([x, y, z]);
    }
    cands.push([P[i * 3], P[i * 3 + 1], P[i * 3 + 2]], [P[j * 3], P[j * 3 + 1], P[j * 3 + 2]],
      [(P[i * 3] + P[j * 3]) / 2, (P[i * 3 + 1] + P[j * 3 + 1]) / 2, (P[i * 3 + 2] + P[j * 3 + 2]) / 2]);
    let bc = Infinity, bp = cands[0];
    for (const p of cands) { const e2 = qerr(qs, p[0], p[1], p[2]); if (e2 < bc) { bc = e2; bp = p; } }
    return { c: Math.max(0, bc), p: bp };
  };
  const heap = new Heap();
  const pushEdge = (i, j) => { const r = best(i, j); heap.push({ c: r.c, i, j, vi: ver[i], vj: ver[j], p: r.p }); };
  const seen = new Set();
  for (let t = 0; t < nf; t++) for (let k = 0; k < 3; k++) {
    const a = F[t * 3 + k], b = F[t * 3 + (k + 1) % 3];
    const key = a < b ? a * nv + b : b * nv + a;
    if (seen.has(key)) continue;
    seen.add(key);
    pushEdge(a, b);
  }
  let faces = nf;
  const n0 = [0, 0, 0], n1 = [0, 0, 0];
  while (faces > targetTris && heap.size) {
    const e = heap.pop();
    const { i, j } = e;
    if (!vAlive[i] || !vAlive[j] || ver[i] !== e.vi || ver[j] !== e.vj) continue;
    // não deixa triângulo virar do avesso
    const old = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2], P[j * 3], P[j * 3 + 1], P[j * 3 + 2]];
    let bad = false;
    for (const v of [i, j]) {
      for (const t of vf[v]) {
        if (!faceAlive[t]) continue;
        const has = F[t * 3] === i || F[t * 3 + 1] === i || F[t * 3 + 2] === i;
        const hasj = F[t * 3] === j || F[t * 3 + 1] === j || F[t * 3 + 2] === j;
        if (has && hasj) continue;
        const l0 = normal(t, n0);
        P[v * 3] = e.p[0]; P[v * 3 + 1] = e.p[1]; P[v * 3 + 2] = e.p[2];
        const l1 = normal(t, n1);
        P[i * 3] = old[0]; P[i * 3 + 1] = old[1]; P[i * 3 + 2] = old[2];
        P[j * 3] = old[3]; P[j * 3 + 1] = old[4]; P[j * 3 + 2] = old[5];
        if (l0 > 0 && l1 > 0 && (n0[0] * n1[0] + n0[1] * n1[1] + n0[2] * n1[2]) / (l0 * l1) < 0.3) { bad = true; break; }
        if (l1 < 1e-14) { bad = true; break; }
      }
      if (bad) break;
    }
    if (bad) continue;
    // colapsa j em i
    P[i * 3] = e.p[0]; P[i * 3 + 1] = e.p[1]; P[i * 3 + 2] = e.p[2];
    for (let m = 0; m < 10; m++) Q[i * 10 + m] += Q[j * 10 + m];
    for (const t of vf[j]) {
      if (!faceAlive[t]) continue;
      const hasi = F[t * 3] === i || F[t * 3 + 1] === i || F[t * 3 + 2] === i;
      if (hasi) { faceAlive[t] = 0; faces--; continue; }
      for (let k = 0; k < 3; k++) if (F[t * 3 + k] === j) F[t * 3 + k] = i;
      vf[i].push(t);
    }
    vAlive[j] = 0;
    vf[j] = [];
    vf[i] = vf[i].filter((t) => faceAlive[t]);
    ver[i]++;
    const nb = new Set();
    for (const t of vf[i]) for (let k = 0; k < 3; k++) if (F[t * 3 + k] !== i) nb.add(F[t * 3 + k]);
    for (const k of nb) pushEdge(i, k);
  }
  // compacta
  const remap = new Int32Array(nv).fill(-1);
  const outP = [];
  const outT = [];
  for (let t = 0; t < nf; t++) {
    if (!faceAlive[t]) continue;
    const a = F[t * 3], b = F[t * 3 + 1], c = F[t * 3 + 2];
    if (a === b || b === c || a === c) continue;
    for (const v of [a, b, c]) {
      if (remap[v] < 0) { remap[v] = outP.length / 3; outP.push(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]); }
      outT.push(remap[v]);
    }
  }
  return { pos: outP, tris: outT };
}

// ============================================================================
//  OS MODELOS
// ============================================================================

/**
 * O Inquilino: bicho grande e pesado. Tronco quase na horizontal com corcova,
 * pernas grossas e dobradas, ombros largos, braços enormes que chegam no chão.
 * Esqueleto: hips, legL/kneeL, legR/kneeR, torso, neck, head, armL/elbowL, armR/elbowR.
 */
export const ENTITY_DIMS = { thigh: 0.5, shin: 0.5, upperArm: 0.56, foreArm: 0.52 };

function inquilino() {
  const b = new Builder();
  const D = ENTITY_DIMS;
  const HIP_Y = 0.94;
  b.bone('hips', null, [0, 0, 0], [0, 0, 0]);
  b.ell([0, HIP_Y, -0.03], [0.19, 0.13, 0.15], 'hips');          // bacia larga
  b.ell([0, HIP_Y + 0.1, -0.06], [0.16, 0.1, 0.12], 'hips');      // lombar
  b.k = 0.015;
  for (const s2 of [-1, 1]) b.ell([0.16 * s2, HIP_Y + 0.07, 0.05], [0.05, 0.03, 0.06], 'hips'); // ossos do quadril saltados
  b.k = null;

  // Pernas grossas, bem dobradas (agachado)
  const legs = [
    ['L', -1, [-0.52, 0, -0.08], [0.92, 0, 0]],
    ['R', 1, [-0.5, 0, 0.1], [0.85, 0, 0]],
  ];
  for (const [n, side, hipRot, kneeRot] of legs) {
    const hipPos = [0.13 * side, HIP_Y, 0];
    b.push(hipPos, hipRot);
    b.bone('leg' + n, 'hips', hipPos, hipRot);
    b.ell([0, -0.17, 0.02], [0.095, 0.21, 0.1], 'leg' + n);     // coxa
    b.limb(D.thigh, 0.09, 0.065, 'leg' + n);
    b.push([0, -D.thigh, 0], kneeRot);
    b.bone('knee' + n, 'leg' + n, [0, -D.thigh, 0], kneeRot);
    b.ell([0, 0, 0.025], [0.065, 0.07, 0.065], 'knee' + n);
    b.ell([0, -0.15, -0.035], [0.065, 0.16, 0.07], 'knee' + n); // panturrilha
    b.limb(D.shin, 0.062, 0.042, 'knee' + n);
    b.push([0, -D.shin, 0], [-(hipRot[0] + kneeRot[0]), 0.2 * side, -hipRot[2]]);
    b.k = 0.025;
    b.box([0, -0.01, 0.07], [0.11, 0.05, 0.28], 'knee' + n, 0.022);
    b.k = 0.006;
    for (let t = 0; t < 4; t++) {
      const x0 = -0.036 + t * 0.024;
      const x1 = -0.04 + t * 0.027;
      b.seg([x0, -0.02, 0.19], [x1, -0.03, 0.27], 0.015, 0.009, 'knee' + n);
      b.seg([x1, -0.03, 0.27], [x1 * 1.05, -0.045, 0.31], 0.008, 0.0015, 'knee' + n); // garra
    }
    b.k = null;
    b.pop(); b.pop(); b.pop();
  }

  // Tronco: quase deitado pra frente, com corcova nas costas
  const TORSO_Y = HIP_Y + 0.04;
  const torsoRot = [1.0, 0.08, -0.05];
  b.push([0, TORSO_Y, 0], torsoRot);
  b.bone('torso', 'hips', [0, TORSO_Y, 0], torsoRot);
  b.ell([0, 0.15, 0.03], [0.16, 0.2, 0.13], 'torso');            // barriga
  b.ell([0, 0.45, 0.01], [0.25, 0.27, 0.17], 'torso');           // caixa torácica
  b.ell([0, 0.48, -0.12], [0.22, 0.22, 0.14], 'torso');          // corcova
  b.ell([0, 0.62, -0.04], [0.31, 0.1, 0.13], 'torso');           // ombros largos
  b.ell([0, 0.17, 0.15], [0.1, 0.12, 0.05], 'torso', [0, 0, 0], 'sub'); // barriga chupada (fome)
  b.k = 0.016;
  for (let i = 0; i < 5; i++) {                                    // costelas
    const y = 0.3 + i * 0.07;
    for (const s2 of [-1, 1]) b.seg([0.04 * s2, y, 0.16], [0.23 * s2, y - 0.07, 0.05], 0.017, 0.012, 'torso');
  }
  b.k = 0.012;
  for (let i = 0; i < 12; i++) {                                   // espinha saltada
    const y = 0.02 + i * 0.058;
    const z = -0.13 - 0.09 * Math.sin((Math.PI * i) / 11);
    b.ell([0, y, z], [0.032, 0.026, 0.04], 'torso');
    // espinhos saindo da coluna, maiores na corcova
    const big = Math.sin((Math.PI * i) / 11);
    if (i % 2 === 0 || big > 0.8) b.seg([0, y, z - 0.02], [0, y + 0.03, z - 0.06 - 0.07 * big], 0.02, 0.003, 'torso');
  }
  b.k = null;

  // Pescoço curto e grosso, cabeça pra frente olhando reto
  const neckRot = [-0.45, 0, 0.04];
  b.push([0, 0.7, 0.04], neckRot);
  b.bone('neck', 'torso', [0, 0.7, 0.04], neckRot);
  b.seg([0, 0, 0], [0, 0.17, 0.01], 0.095, 0.075, 'neck');
  const headRot = [-0.55, 0.15, 0.35];
  b.push([0, 0.2, 0.02], headRot);
  b.bone('head', 'neck', [0, 0.2, 0.02], headRot);
  b.ell([0, 0.06, -0.01], [0.12, 0.15, 0.14], 'head');           // crânio
  b.ell([0, 0.1, -0.11], [0.09, 0.11, 0.12], 'head');            // crânio alongado pra trás
  b.ell([0, -0.005, 0.09], [0.085, 0.06, 0.11], 'head');         // maxilar superior
  b.ell([0, -0.1, 0.07], [0.075, 0.04, 0.11], 'head', [0.35, 0, 0]); // mandíbula caída (boca aberta)
  b.ell([0, 0.11, 0.08], [0.11, 0.035, 0.06], 'head');           // testa / sobrancelha
  b.ell([0, 0.035, 0.16], [0.03, 0.025, 0.035], 'head');         // focinho
  for (const s2 of [-1, 1]) {
    b.ell([0.05 * s2, 0.085, 0.125], [0.03, 0.022, 0.03], 'head', [0, 0, 0], 'sub');  // órbitas
    b.ell([0.085 * s2, 0.0, 0.08], [0.025, 0.04, 0.03], 'head', [0, 0, 0], 'sub');    // bochecha funda
    b.ell([0.013 * s2, 0.038, 0.19], [0.007, 0.012, 0.012], 'head', [0, 0, 0], 'sub'); // narina
  }
  b.k = 0.012;
  b.ell([0, -0.06, 0.12], [0.065, 0.035, 0.07], 'head', [0.2, 0, 0], 'sub');         // bocarra
  b.k = 0.003;
  for (let t = 0; t < 9; t++) {                                     // dentes
    const a = -1.0 + (2.0 * t) / 8;
    const x = 0.06 * Math.sin(a);
    const z = 0.105 + 0.06 * Math.cos(a);
    const len = 0.022 + (t === 1 || t === 7 ? 0.014 : 0);           // presas
    b.seg([x, -0.035, z], [x * 0.96, -0.035 - len, z + 0.004], 0.0085, 0.0012, 'head');
    if (t % 2 === 0) b.seg([x * 0.92, -0.095, z - 0.012], [x * 0.9, -0.095 + len * 0.8, z - 0.008], 0.008, 0.0012, 'head');
  }
  b.k = null;
  b.pop(); b.pop();

  // Braços enormes: pendem pra frente e os dedos quase arrastam no chão
  const arms = [
    // ângulos calculados pra mão (nós dos dedos) pousar logo à frente do corpo
    ['L', -1, [-0.29, 0.6, 0.02], [-0.81, 0, -0.16], [-0.675, 0, 0]],
    ['R', 1, [0.29, 0.6, 0.02], [-1.01, 0, 0.02], [-0.525, 0, 0]],
  ];
  for (const [n, side, pos, rot, elbowRot] of arms) {
    b.push(pos, rot);
    b.bone('arm' + n, 'torso', pos, rot);
    b.ell([0, -0.02, 0], [0.11, 0.12, 0.11], 'arm' + n);         // deltoide
    b.ell([0, -0.26, 0.01], [0.085, 0.2, 0.09], 'arm' + n);      // bíceps
    b.limb(D.upperArm, 0.08, 0.06, 'arm' + n);
    b.push([0, -D.upperArm, 0], elbowRot);
    b.bone('elbow' + n, 'arm' + n, [0, -D.upperArm, 0], elbowRot);
    b.ell([0, 0, -0.01], [0.065, 0.065, 0.065], 'elbow' + n);
    b.k = 0.01;
    b.seg([0, 0.01, -0.05], [0, 0.04, -0.12], 0.026, 0.004, 'elbow' + n);  // ponta do cotovelo
    b.ell([0, -0.2, 0.005], [0.082, 0.18, 0.074], 'elbow' + n);  // antebraço
    b.limb(D.foreArm, 0.07, 0.05, 'elbow' + n);
    b.push([0, -D.foreArm, 0], [0.12, 0, 0.1 * side]);
    b.k = 0.02;
    b.box([0, -0.07, 0.01], [0.15, 0.16, 0.06], 'elbow' + n, 0.025); // palma larga
    b.k = 0.007;
    for (let f = 0; f < 4; f++) {
      const len = 0.21 + (f === 1 || f === 2 ? 0.04 : 0);
      b.push([-0.052 + f * 0.035, -0.14, 0.005], [0.2, 0, (f - 1.5) * 0.07]);
      b.limb(len * 0.55, 0.021, 0.017, 'elbow' + n);
      b.push([0, -len * 0.55, 0], [-0.75, 0, 0]);                 // dedos dobrados (apoio nos nós)
      b.limb(len * 0.45, 0.016, 0.009, 'elbow' + n);
      b.push([0, -len * 0.45, 0], [-0.5, 0, 0]);
      b.k = 0.003;
      b.limb(0.055, 0.011, 0.002, 'elbow' + n);                      // garra
      b.k = 0.007;
      b.pop(); b.pop(); b.pop();
    }
    b.seg([-0.07 * side, -0.05, 0.03], [-0.1 * side, -0.14, 0.07], 0.022, 0.014, 'elbow' + n); // polegar
    b.k = null;
    b.pop(); b.pop(); b.pop();
  }
  b.pop();
  return b;
}

/**
 * Manequim de vitrine: corpo contínuo, juntas discretas, poses de loja.
 * pose: inclinação do quadril, perna relaxada, giro do tronco, cabeça, braços.
 */
const POSES = {
  normal: {      // peso na perna esquerda, mão direita na cintura, cabeça virada
    hipTilt: 0.07, lean: 0.02, twist: 0.12, head: [0.08, -0.35, 0.1],
    legL: [[0.0, 0, 0.02], [0, 0, 0]], legR: [[-0.18, 0, -0.06], [0.32, 0, 0]],
    armL: [[0.1, 0, -0.12], [-0.25, 0, 0]], armR: [[-0.15, 0, 0.55], [-1.6, 0, -0.3]],
  },
  semBraco: {    // contraposto invertido, braço que sobrou caído
    hipTilt: -0.06, lean: 0.0, twist: -0.1, head: [0.15, 0.25, -0.12],
    legL: [[-0.15, 0, 0.05], [0.28, 0, 0]], legR: [[0.0, 0, -0.02], [0, 0, 0]],
    armL: null, armR: [[0.05, 0, 0.1], [-0.15, 0, 0]],
  },
  semCabeca: {   // reto, mãos juntas na frente
    hipTilt: 0.02, lean: 0.03, twist: 0, head: null,
    legL: [[0.0, 0, 0.03], [0.02, 0, 0]], legR: [[0.0, 0, -0.03], [0.02, 0, 0]],
    armL: [[-0.3, 0, -0.05], [-0.9, 0, 0.35]], armR: [[-0.3, 0, 0.05], [-0.9, 0, -0.35]],
  },
  alcancando: {  // passo à frente, braços estendidos, cabeça baixa
    hipTilt: 0.03, lean: 0.12, twist: 0.08, head: [0.35, 0.1, 0.15],
    legL: [[-0.35, 0, 0.03], [0.4, 0, 0]], legR: [[0.18, 0, -0.03], [0.05, 0, 0]],
    armL: [[-1.25, 0, -0.1], [-0.2, 0, 0]], armR: [[-1.45, 0.1, 0.05], [-0.35, 0, 0]],
  },
  bracosAbertos: { // braços abertos caídos, cabeça jogada pra trás
    hipTilt: -0.03, lean: -0.05, twist: 0, head: [-0.35, 0.05, 0.2],
    legL: [[0.0, 0, 0.06], [0, 0, 0]], legR: [[0.0, 0, -0.06], [0, 0, 0]],
    armL: [[-0.15, 0, -1.05], [-0.3, 0, 0]], armR: [[-0.2, 0, 1.15], [-0.2, 0, 0]],
  },
};

function manequim(variant) {
  const b = new Builder();
  const P = 'body';
  const pose = POSES[variant];

  // Bacia (inclinada pro lado do peso)
  b.push([0, 0.95, 0], [0, 0, pose.hipTilt]);
  b.ell([0, 0, 0], [0.18, 0.12, 0.12], P);
  b.ell([0, -0.06, -0.035], [0.15, 0.1, 0.1], P);   // glúteo
  for (const [side, n] of [[-1, 'legL'], [1, 'legR']]) {
    const [hipRot, kneeRot] = pose[n];
    b.push([0.095 * side, -0.03, 0], hipRot);
    b.ell([0, -0.08, 0.005], [0.085, 0.13, 0.085], P);   // coxa
    b.groove([0, -0.06, 0], [0, 0, 0], 0.003, 0.006, 0.11); // emenda do quadril
    b.limb(0.43, 0.07, 0.05, P);
    b.push([0, -0.43, 0], kneeRot);
    b.ell([0, 0, 0.01], [0.05, 0.055, 0.05], P);          // joelho
    b.groove([0, 0, 0], [0, 0, 0], 0.0025, 0.005, 0.07);  // emenda do joelho
    b.ell([0, -0.13, -0.012], [0.05, 0.11, 0.055], P);    // panturrilha
    b.limb(0.43, 0.05, 0.035, P);
    b.push([0, -0.43, 0], [-(hipRot[0] + kneeRot[0]), 0, -pose.hipTilt]);
    b.box([0, -0.02, 0.05], [0.08, 0.05, 0.22], P, 0.025); // pé
    b.pop(); b.pop(); b.pop();
  }

  // Tronco: compensa a bacia, inclina e gira
  b.push([0, 0.04, 0], [pose.lean, pose.twist, -pose.hipTilt * 1.6]);
  b.ell([0, 0.18, 0], [0.135, 0.2, 0.09], P);           // cintura
  b.ell([0, 0.42, 0.005], [0.17, 0.15, 0.105], P);      // peito
  b.ell([0, 0.36, -0.03], [0.14, 0.12, 0.08], P);       // costas
  b.ell([0, 0.53, 0], [0.19, 0.06, 0.08], P);           // linha dos ombros
  b.groove([0, 0.09, 0], [0, 0, 0], 0.003, 0.007, 0.2); // emenda da cintura (o tronco desencaixa)
  b.k = 0.01;
  b.ell([0.09, 0.44, 0.1], [0.025, 0.02, 0.02], P, [0, 0, 0], 'sub');   // lasca no peito
  b.ell([-0.12, 0.25, 0.06], [0.018, 0.03, 0.02], P, [0, 0, 0], 'sub'); // lasca na cintura
  b.k = null;

  if (pose.head) {
    b.seg([0, 0.56, 0], [0, 0.68, 0.005], 0.052, 0.045, P);
    b.push([0, 0.74, 0.01], pose.head);
    b.ell([0, 0, 0], [0.088, 0.122, 0.1], P);
    b.ell([0, -0.06, 0.03], [0.055, 0.05, 0.06], P);    // queixo
    // rosto abstrato de manequim antigo: sobrancelha, nariz, órbitas rasas, lábios
    b.k = 0.012;
    b.ell([0, 0.035, 0.075], [0.06, 0.014, 0.03], P);    // arco da sobrancelha
    b.ell([0, 0.0, 0.1], [0.014, 0.035, 0.02], P, [-0.15, 0, 0]); // nariz
    b.ell([0, -0.052, 0.088], [0.024, 0.008, 0.012], P); // lábios
    b.k = 0.008;
    for (const s2 of [-1, 1]) b.ell([0.032 * s2, 0.015, 0.092], [0.022, 0.012, 0.014], P, [0, 0, 0], 'sub'); // órbitas
    b.ell([-0.06, 0.06, 0.06], [0.015, 0.02, 0.015], P, [0, 0, 0], 'sub'); // lasca na testa
    b.k = null;
    b.pop();
    b.groove([0, 0.585, 0], [0, 0, 0], 0.0025, 0.006, 0.08); // emenda do pescoço
  } else {
    b.seg([0, 0.56, 0], [0, 0.6, 0], 0.052, 0.05, P);
  }

  for (const [side, n] of [[-1, 'armL'], [1, 'armR']]) {
    if (!pose[n]) { b.ell([0.19 * side, 0.5, 0], [0.065, 0.07, 0.065], P); continue; }
    const [shRot, elRot] = pose[n];
    b.push([0.2 * side, 0.5, 0], shRot);
    b.ell([0, -0.02, 0], [0.065, 0.075, 0.065], P);     // deltoide
    b.groove([0, -0.06, 0], [0, 0, 0], 0.0025, 0.006, 0.08); // emenda do ombro
    b.limb(0.29, 0.046, 0.038, P);
    b.push([0, -0.29, 0], elRot);
    b.ell([0, 0, 0], [0.038, 0.04, 0.038], P);
    b.limb(0.26, 0.037, 0.028, P);
    b.groove([0, -0.25, 0], [0, 0, 0], 0.0022, 0.005, 0.045); // emenda do pulso
    b.push([0, -0.27, 0], [0.1, 0, 0]);
    b.box([0, -0.035, 0.004], [0.05, 0.07, 0.024], P, 0.011);  // palma
    b.k = 0.004;
    for (let f = 0; f < 4; f++) {                                // dedos levemente curvados
      b.push([-0.018 + f * 0.012, -0.068, 0.004], [0.25, 0, (f - 1.5) * 0.04]);
      b.limb(0.04, 0.0065, 0.0058, P);
      b.push([0, -0.04, 0], [0.3, 0, 0]);
      b.limb(0.032, 0.0058, 0.005, P);
      b.pop(); b.pop();
    }
    b.seg([-0.026 * side, -0.01, 0.012], [-0.04 * side, -0.055, 0.025], 0.009, 0.007, P); // polegar
    b.k = null;
    b.pop(); b.pop(); b.pop();
  }
  b.pop(); b.pop();
  return b;
}

// ============================================================================

function boneWorld(bones) {
  const W = {};
  const get = (n) => {
    if (W[n]) return W[n];
    const bn = bones[n];
    const m = compose(bn.pos, bn.rot);
    W[n] = bn.parent ? mul(get(bn.parent), m) : m;
    return W[n];
  };
  for (const n in bones) get(n);
  return W;
}

function generate(name, b, opts) {
  const t0 = Date.now();
  const field = buildField(b.prims, opts.voxel, opts);
  const dense = surfaceNets(field);
  const flipped = orient(dense, field);
  taubin(dense, opts.smooth ?? 6);
  const simple = simplify(dense, opts.targetTris);
  const out = {
    name,
    positions: simple.pos.map((x) => Math.round(x * 10000) / 10000),
    indices: simple.tris,
  };

  const nv = simple.pos.length / 3;
  if (opts.uv) {
    // projeção cilíndrica (pra textura do manequim)
    out.uvs = [];
    for (let v = 0; v < nv; v++) {
      const x = simple.pos[v * 3], y = simple.pos[v * 3 + 1], z = simple.pos[v * 3 + 2];
      out.uvs.push(Math.round((Math.atan2(x, z) / (2 * Math.PI) + 0.5) * 2000) / 1000, Math.round(y * 1000) / 1000);
    }
  }
  if (opts.meta) out.meta = opts.meta;
  if (opts.colors) {
    // cor de cada vértice = cor da peça (roupa/pele/cabelo) mais próxima
    const colored = b.prims.filter((p) => p.op === 'add' && p.col);
    out.colors = [];
    for (let v = 0; v < nv; v++) {
      const p = [simple.pos[v * 3], simple.pos[v * 3 + 1], simple.pos[v * 3 + 2]];
      let best = Infinity, col = [128, 128, 128];
      for (const pr of colored) {
        const d = primDist(pr, p) - (pr.prio ?? 0);
        if (d < best) { best = d; col = typeof pr.col === 'function' ? pr.col(p) : pr.col; }
      }
      out.colors.push(...col);
    }
  }
  if (opts.ao) {
    // sombra assada + variação de tom (pele/tecido nunca é uma cor só)
    const ao = bakeAO(simple.pos, simple.tris, field, opts.aoSteps);
    const nz = makeNoise((opts.seed ?? 1) + 99);
    if (!out.colors) out.colors = Array.from({ length: nv * 3 }, () => 255);
    for (let v = 0; v < nv; v++) {
      const x = simple.pos[v * 3], y = simple.pos[v * 3 + 1], z = simple.pos[v * 3 + 2];
      const tint = 1 + nz([x, y, z], 9, 2) * 0.5 * (opts.tint ?? 0.16);
      const shade = (opts.aoMin ?? 0.35) + (1 - (opts.aoMin ?? 0.35)) * Math.pow(ao[v], 1.3);
      for (let c = 0; c < 3; c++) out.colors[v * 3 + c] = Math.round(Math.min(255, out.colors[v * 3 + c] * shade * tint));
    }
  } else if (out.colors) {
    out.colors = out.colors.map((c) => Math.round(c));
  }
  if (opts.skin) {
    // pesos: cada vértice segue as peças mais próximas (transição suave nas juntas)
    const names = Object.keys(b.bones);
    const parts = names.map((n) => b.prims.filter((p) => p.part === n && p.op === 'add'));
    out.bones = names.map((n) => ({ name: n, parent: b.bones[n].parent, pos: b.bones[n].pos, rot: b.bones[n].rot }));
    out.skinIndex = [];
    out.skinWeight = [];
    for (let v = 0; v < nv; v++) {
      const p = [simple.pos[v * 3], simple.pos[v * 3 + 1], simple.pos[v * 3 + 2]];
      const w = parts.map((ps) => {
        let d = Infinity;
        for (const pr of ps) d = Math.min(d, primDist(pr, p));
        return Math.exp(-Math.max(d, 0) / 0.03);
      });
      const order = w.map((x, i) => [x, i]).sort((a, c) => c[0] - a[0]).slice(0, 4);
      const sum = order.reduce((s, [x]) => s + x, 0) || 1;
      for (let k = 0; k < 4; k++) {
        out.skinIndex.push(order[k] ? order[k][1] : 0);
        out.skinWeight.push(order[k] ? Math.round((order[k][0] / sum) * 1000) / 1000 : 0);
      }
    }
  }
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, `${name}.json`), JSON.stringify(out));
  console.log(`${name}: malha densa ${dense.tris.length / 3} tri (${flipped} reorientados) → ${simple.tris.length / 3} tri  (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
}

const ENTITY = { voxel: 0.0055, blend: 0.032, meta: { shin: ENTITY_DIMS.shin, foreArm: ENTITY_DIMS.foreArm, eyes: [[-0.05, 0.085, 0.112], [0.05, 0.085, 0.112]] }, bump: 0.005, bumpFreq: 20, wrinkle: 0.002, wrinkleFreq: 80, targetTris: 8000, seed: 7, skin: true, smooth: 4, ao: true, aoMin: 0.22, tint: 0.3 };
const MANEQUIM = { voxel: 0.006, blend: 0.035, bump: 0.002, bumpFreq: 12, wrinkle: 0.0008, wrinkleFreq: 50, targetTris: 3000, seed: 3, uv: true, smooth: 6, ao: true, aoMin: 0.42, tint: 0.1 };


// =============================================================================
//  MÓVEIS DO CENÁRIO
//  Mesmo processo dos personagens (sólido SDF → relevo de ruído → malha → redução),
//  mas com vários grupos de material por móvel e UV projetada em metros.
//  Cada móvel é modelado já na orientação do mundo, com a origem no chão, no centro
//  da caixa de colisão que ele substitui.
// =============================================================================

const bx = (b, c, s, r = 0.008, rot = [0, 0, 0], op = 'add') => b.box(c, s, null, r, rot, op);
const sg = (b, a, c, r1, r2 = r1, op = 'add') => b.seg(a, c, r1, r2, null, op);
const el = (b, c, r, rot = [0, 0, 0], op = 'add') => b.ell(c, r, null, rot, op);
const B = () => new Builder();

/** Pé torneado: cone com anéis. */
function turnedLeg(b, x, z, top, r = 0.028) {
  sg(b, [x, 0, z], [x, top, z], r * 0.7, r);
  el(b, [x, top * 0.72, z], [r * 1.3, 0.018, r * 1.3]);
  el(b, [x, top * 0.3, z], [r * 1.15, 0.015, r * 1.15]);
}

const PROPS = {
  sofa() {
    const fab = B(), wood = B();
    fab.k = 0.012;
    bx(fab, [0, 0.24, 0], [2.3, 0.2, 0.86], 0.04);                        // estrutura
    for (const x of [-0.76, 0, 0.76]) {
      bx(fab, [x, 0.4, -0.04], [0.74, 0.15, 0.76], 0.06);                // almofadas do assento
      bx(fab, [x, 0.68, 0.33], [0.74, 0.42, 0.2], 0.08, [0.16, 0, 0]);   // almofadas do encosto
    }
    el(fab, [0.02, 0.46, -0.04], [0.3, 0.05, 0.3], [0, 0, 0], 'sub');     // afundado do meio (alguém sentava ali)
    bx(fab, [0, 0.58, 0.47], [2.36, 0.66, 0.16], 0.05);                   // encosto
    for (const s of [-1, 1]) {
      bx(fab, [1.1 * s, 0.42, 0], [0.18, 0.46, 0.92], 0.07);              // braços
      sg(fab, [1.1 * s, 0.64, -0.44], [1.1 * s, 0.64, 0.45], 0.1);        // rolo do braço
    }
    for (const x of [-1.05, 1.05]) for (const z of [-0.35, 0.38]) sg(wood, [x, 0.15, z], [x * 1.01, 0, z], 0.028, 0.018);
    return { size: [2.4, 0.95, 0.94], groups: { fabric: fab, darkWood: wood }, voxel: 0.011, tris: 2400, bump: 0.004, bumpFreq: 7 };
  },

  tv() {
    const b = B();
    bx(b, [0, 0.3, 0.16], [0.8, 0.6, 0.18], 0.035);                       // moldura
    bx(b, [0, 0.33, 0.27], [0.64, 0.48, 0.06], 0.03, [0, 0, 0], 'sub');   // vão da tela
    sg(b, [0, 0.3, 0.08], [0, 0.28, -0.22], 0.27, 0.12);                  // tubo de trás
    bx(b, [0, 0.03, 0.02], [0.6, 0.06, 0.4], 0.02);                       // base
    for (let i = 0; i < 6; i++) bx(b, [0, 0.36 + i * 0.03, -0.16], [0.3, 0.012, 0.1], 0.004, [0, 0, 0], 'sub'); // ventilação
    for (const y of [0.1, 0.16]) el(b, [0.34, y, 0.255], [0.018, 0.018, 0.012]); // botões
    sg(b, [0.05, 0.56, -0.05], [0.26, 0.95, -0.12], 0.009, 0.005);        // antena
    sg(b, [-0.05, 0.56, -0.05], [-0.3, 0.9, -0.1], 0.009, 0.005);
    return { size: [0.8, 0.6, 0.5], groups: { darkPlastic: b }, voxel: 0.006, tris: 900, bump: 0.0008, bumpFreq: 15 };
  },

  rack() {
    const b = B(), m = B();
    bx(b, [0, 0.575, 0], [1.6, 0.05, 0.5], 0.01);
    for (const s of [-1, 1]) bx(b, [0.78 * s, 0.3, 0], [0.04, 0.56, 0.48], 0.006);
    bx(b, [0, 0.06, 0], [1.56, 0.04, 0.48], 0.006);
    bx(b, [0, 0.3, -0.23], [1.56, 0.52, 0.025], 0.004);
    for (const s of [-1, 1]) bx(b, [0.38 * s, 0.31, 0.225], [0.74, 0.46, 0.025], 0.006); // portas
    bx(b, [0, 0.31, 0.24], [0.012, 0.46, 0.02], 0.002, [0, 0, 0], 'sub');
    for (const s of [-1, 1]) el(m, [0.06 * s, 0.32, 0.25], [0.014, 0.014, 0.014]);
    return { size: [1.6, 0.6, 0.5], groups: { darkWood: b, metal: m }, voxel: 0.008, tris: 700 };
  },

  estante() { // estante da sala, aberta pra -x
    const w = B(), bk = B();
    for (const s of [-1, 1]) bx(w, [0, 0.9, 0.58 * s], [0.6, 1.8, 0.04], 0.006);
    bx(w, [0.28, 0.9, 0], [0.04, 1.8, 1.16], 0.004);
    for (const y of [0.04, 0.47, 0.9, 1.33, 1.78]) bx(w, [0, y, 0], [0.6, 0.035, 1.16], 0.006);
    const r = rng(11);
    bk.k = 0.002;
    for (const y of [0.06, 0.49, 0.92, 1.35]) {
      let z = -0.55;
      while (z < 0.5) {
        const t = r() * 0.025 + 0.028, h = 0.22 + r() * 0.14, d = 0.2 + r() * 0.06;
        if (r() < 0.12) { z += 0.06 + r() * 0.1; continue; }   // buraco na fileira
        if (r() < 0.08 && z < 0.3) {                            // pilha deitada
          for (let k = 0; k < 3; k++) bx(bk, [0.26 - 0.13, y + 0.02 + k * 0.04, z + 0.13], [0.24, 0.035, 0.24 - k * 0.02], 0.004);
          z += 0.3;
          continue;
        }
        const lean = r() < 0.1 ? 0.25 : (r() - 0.5) * 0.04;
        bx(bk, [0.26 - d / 2, y + h / 2 + 0.01, z + t / 2], [d, h, t], 0.004, [lean, 0, 0]);
        z += t + 0.004;
      }
    }
    return { size: [0.6, 1.8, 1.2], groups: { darkWood: w, cardboard: bk }, voxel: 0.0075, tris: 2600, bump: 0.0008 };
  },

  mesinha() {
    const b = B();
    bx(b, [0, 0.68, 0], [0.6, 0.04, 0.6], 0.012);
    bx(b, [0, 0.6, 0], [0.5, 0.1, 0.5], 0.006);
    bx(b, [0, 0.2, 0], [0.48, 0.025, 0.48], 0.006);
    for (const x of [-0.24, 0.24]) for (const z of [-0.24, 0.24]) turnedLeg(b, x, z, 0.66, 0.022);
    return { size: [0.6, 0.7, 0.6], groups: { wood: b }, voxel: 0.006, tris: 700 };
  },

  bancada() { // bancada da cozinha, frente pra -z
    const w = B(), top = B(), m = B();
    bx(w, [0, 0.46, 0.02], [3.38, 0.78, 0.56], 0.01);
    bx(w, [0, 0.04, -0.27], [3.4, 0.09, 0.1], 0.004, [0, 0, 0], 'sub');          // rodapé recuado
    for (let i = 1; i < 6; i++) bx(w, [-1.69 + i * 0.563, 0.47, -0.26], [0.01, 0.68, 0.03], 0.002, [0, 0, 0], 'sub'); // vãos das portas
    bx(w, [0, 0.72, -0.26], [3.38, 0.01, 0.03], 0.002, [0, 0, 0], 'sub');          // linha das gavetas
    for (let i = 0; i < 6; i++) sg(m, [-1.69 + (i + 0.5) * 0.563 - 0.08, 0.66, -0.27], [-1.69 + (i + 0.5) * 0.563 + 0.08, 0.66, -0.27], 0.009);
    bx(top, [0, 0.88, 0], [3.44, 0.04, 0.62], 0.006);
    bx(top, [0.3, 0.86, -0.02], [0.52, 0.18, 0.38], 0.03, [0, 0, 0], 'sub');       // cuba
    sg(m, [0.3, 0.9, 0.24], [0.3, 1.12, 0.24], 0.016);                              // torneira
    sg(m, [0.3, 1.12, 0.24], [0.3, 1.1, 0.08], 0.013, 0.01);
    return { size: [3.4, 0.9, 0.6], groups: { enamel: w, metal: top, darkPlastic: m }, voxel: 0.009, tris: 1800 };
  },

  geladeira() { // anos 70, frente pra -z
    const b = B(), m = B();
    bx(b, [0, 0.93, 0], [0.68, 1.74, 0.66], 0.07);
    bx(b, [0, 1.27, -0.33], [0.7, 0.012, 0.04], 0.003, [0, 0, 0], 'sub');          // porta do congelador
    for (let i = 0; i < 5; i++) bx(b, [0, 0.1 + i * 0.025, -0.33], [0.5, 0.01, 0.04], 0.003, [0, 0, 0], 'sub'); // grade
    sg(m, [0.27, 1.34, -0.36], [0.27, 1.56, -0.36], 0.016);
    sg(m, [0.27, 0.8, -0.36], [0.27, 1.18, -0.36], 0.016);
    for (const y of [1.34, 1.56, 0.8, 1.18]) sg(m, [0.27, y, -0.36], [0.27, y, -0.32], 0.012);
    bx(m, [-0.18, 1.6, -0.335], [0.16, 0.04, 0.01], 0.003);                        // plaquinha da marca
    for (const x of [-0.28, 0.28]) for (const z of [-0.26, 0.26]) sg(m, [x, 0.06, z], [x, 0, z], 0.025);
    return { size: [0.7, 1.8, 0.7], groups: { enamel: b, metal: m }, voxel: 0.008, tris: 900, bump: 0.0012, bumpFreq: 6 };
  },

  mesa() {
    const b = B();
    bx(b, [0, 0.725, 0], [1.4, 0.05, 0.9], 0.012);
    bx(b, [0, 0.65, 0], [1.26, 0.1, 0.76], 0.006);
    bx(b, [0, 0.65, 0], [1.2, 0.12, 0.7], 0.004, [0, 0, 0], 'sub');
    for (const x of [-0.62, 0.62]) for (const z of [-0.37, 0.37]) turnedLeg(b, x, z, 0.7, 0.03);
    return { size: [1.4, 0.75, 0.9], groups: { wood: b }, voxel: 0.0075, tris: 900 };
  },

  cadeira() { // encosto pra -z
    const b = B();
    bx(b, [0, 0.43, 0], [0.42, 0.04, 0.4], 0.01);
    for (const x of [-0.17, 0.17]) {
      sg(b, [x, 0, 0.17], [x, 0.42, 0.17], 0.016, 0.019);
      sg(b, [x, 0, -0.17], [x, 0.94, -0.22], 0.017, 0.02);
    }
    for (const y of [0.6, 0.72, 0.84]) bx(b, [0, y, -0.17 - (y - 0.43) * 0.1], [0.34, 0.05, 0.022], 0.006, [0.1, 0, 0]);
    for (const z of [-0.17, 0.17]) sg(b, [-0.17, 0.16, z], [0.17, 0.16, z], 0.011);
    return { size: [0.42, 0.95, 0.44], groups: { wood: b }, voxel: 0.006, tris: 600 };
  },

  cadeiraEscritorio() { // encosto pra -z
    const f = B(), m = B();
    f.k = 0.015;
    bx(f, [0, 0.45, 0.02], [0.48, 0.08, 0.46], 0.035);
    bx(f, [0, 0.8, -0.22], [0.44, 0.5, 0.07], 0.04, [-0.08, 0, 0]);
    sg(m, [0, 0.12, 0], [0, 0.42, 0], 0.025);
    sg(m, [0, 0.45, -0.18], [0, 0.6, -0.24], 0.02);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      sg(m, [0, 0.12, 0], [Math.sin(a) * 0.26, 0.06, Math.cos(a) * 0.26], 0.018, 0.014);
      el(m, [Math.sin(a) * 0.26, 0.03, Math.cos(a) * 0.26], [0.025, 0.03, 0.03]);
    }
    return { size: [0.5, 1.07, 0.5], groups: { fabric: f, metal: m }, voxel: 0.006, tris: 900, bump: 0.002 };
  },

  mesaEscritorio() { // lado de quem senta: -z
    const b = B(), m = B();
    bx(b, [0, 0.73, 0], [2.4, 0.04, 0.8], 0.008);
    bx(b, [-0.88, 0.36, 0], [0.56, 0.71, 0.74], 0.006);                    // gaveteiro
    for (const y of [0.24, 0.46]) bx(b, [-0.88, y, -0.37], [0.56, 0.01, 0.03], 0.002, [0, 0, 0], 'sub');
    for (const y of [0.12, 0.35, 0.58]) bx(m, [-0.88, y, -0.38], [0.12, 0.02, 0.02], 0.006);
    bx(b, [1.17, 0.36, 0], [0.04, 0.71, 0.76], 0.004);
    bx(b, [0.15, 0.45, 0.36], [2.0, 0.45, 0.02], 0.004);                   // painel do fundo
    return { size: [2.4, 0.75, 0.8], groups: { darkWood: b, metal: m }, voxel: 0.008, tris: 900 };
  },

  rackSistema() { // frente pra -x
    const b = B(), eq = B();
    for (const z of [-0.28, 0.28]) bx(b, [0, 1.0, z], [0.7, 2.0, 0.04], 0.006);
    bx(b, [0.33, 1.0, 0], [0.04, 2.0, 0.6], 0.004);
    for (const y of [0.03, 1.97]) bx(b, [0, y, 0], [0.7, 0.06, 0.6], 0.006);
    for (let i = 0; i < 10; i++) bx(b, [0.1, 1.6 + i * 0.03, -0.3], [0.3, 0.012, 0.04], 0.003, [0, 0, 0], 'sub'); // ventilação
    for (const [y, h] of [[0.3, 0.12], [0.5, 0.1], [0.7, 0.1], [0.95, 0.16], [1.25, 0.1], [1.5, 0.12]]) {
      bx(eq, [-0.02, y, 0], [0.62, h, 0.5], 0.006);
      bx(eq, [-0.33, y, -0.05], [0.02, h * 0.3, 0.3], 0.003, [0, 0, 0], 'sub');  // boca de fita
    }
    return { size: [0.7, 2.0, 0.6], groups: { metal: b, darkPlastic: eq }, voxel: 0.008, tris: 1000 };
  },

  arquivo() { // frente pra +x
    const b = B(), m = B();
    for (const z of [-0.4, 0.4]) {
      bx(b, [0, 0.7, z], [0.5, 1.4, 0.78], 0.01);
      for (let i = 1; i < 4; i++) bx(b, [0.25, i * 0.35, z], [0.03, 0.01, 0.76], 0.002, [0, 0, 0], 'sub');
      for (let i = 0; i < 4; i++) {
        bx(m, [0.26, 0.24 + i * 0.35, z], [0.02, 0.025, 0.14], 0.006);
        bx(m, [0.255, 0.3 + i * 0.35, z], [0.01, 0.04, 0.08], 0.003);       // porta-etiqueta
      }
    }
    return { size: [0.5, 1.4, 1.6], groups: { darkWood: b, metal: m }, voxel: 0.008, tris: 900 };
  },

  cama() { // cabeceira em -z
    const w = B(), s = B();
    for (const x of [-0.77, 0.77]) bx(w, [x, 0.28, 0], [0.06, 0.2, 2.12], 0.01);
    bx(w, [0, 0.36, 0], [1.5, 0.04, 2.06], 0.006);
    for (const x of [-0.76, 0.76]) for (const z of [-1.06, 1.06]) bx(w, [x, 0.15, z], [0.08, 0.3, 0.08], 0.01);
    bx(w, [0, 0.66, -1.07], [1.62, 0.9, 0.07], 0.01);                    // cabeceira
    el(w, [0, 1.07, -1.07], [0.81, 0.14, 0.035]);
    bx(w, [0, 0.66, -1.03], [1.3, 0.55, 0.04], 0.02, [0, 0, 0], 'sub');  // almofadado entalhado
    bx(w, [0, 0.36, 1.08], [1.62, 0.42, 0.06], 0.01);                    // peseira
    s.k = 0.03;
    bx(s, [0, 0.48, 0.02], [1.48, 0.2, 2.0], 0.07);                     // colchão
    for (const x of [-0.36, 0.36]) el(s, [x, 0.63, -0.8], [0.3, 0.08, 0.16]); // travesseiros
    bx(s, [0.0, 0.6, 0.32], [1.58, 0.07, 1.36], 0.035);                  // edredom
    // ... e o volume embaixo do edredom. Do tamanho de uma pessoa encolhida.
    el(s, [0.25, 0.68, 0.15], [0.2, 0.12, 0.42], [0, 0.2, 0]);
    el(s, [0.3, 0.66, 0.62], [0.16, 0.08, 0.28], [0, 0.15, 0]);
    return { size: [1.62, 1.21, 2.2], groups: { darkWood: w, sheet: s }, voxel: 0.011, tris: 2400, bump: 0.006, bumpFreq: 5 };
  },

  criadoMudo() { // frente pra -x
    const b = B(), m = B();
    bx(b, [0, 0.33, 0], [0.48, 0.5, 0.48], 0.008);
    bx(b, [0, 0.59, 0], [0.5, 0.03, 0.5], 0.008);
    bx(b, [-0.2, 0.25, 0], [0.12, 0.18, 0.42], 0.006, [0, 0, 0], 'sub');  // nicho
    bx(b, [-0.24, 0.46, 0], [0.03, 0.01, 0.44], 0.002, [0, 0, 0], 'sub'); // gaveta
    el(m, [-0.25, 0.51, 0], [0.012, 0.016, 0.016]);
    for (const x of [-0.2, 0.2]) for (const z of [-0.2, 0.2]) sg(b, [x, 0.08, z], [x, 0, z], 0.022, 0.015);
    return { size: [0.5, 0.6, 0.5], groups: { wood: b, metal: m }, voxel: 0.006, tris: 500 };
  },

  guardaRoupa() { // frente pra +x
    const b = B(), m = B();
    bx(b, [0, 1.02, 0], [0.76, 1.86, 1.56], 0.01);
    bx(b, [0.02, 1.97, 0], [0.82, 0.07, 1.62], 0.02);                    // moldura de cima
    bx(b, [0, 0.07, 0], [0.74, 0.08, 1.52], 0.006);
    bx(b, [0.38, 1.04, 0], [0.04, 1.8, 0.012], 0.002, [0, 0, 0], 'sub'); // vão entre as portas (escuro)
    for (const z of [-0.4, 0.4]) for (const [y, h] of [[1.45, 0.75], [0.6, 0.75]]) bx(b, [0.39, y, z], [0.03, h, 0.6], 0.015, [0, 0, 0], 'sub');
    for (const z of [-0.05, 0.05]) sg(m, [0.4, 0.95, z], [0.4, 1.15, z], 0.01);
    return { size: [0.8, 2.0, 1.6], groups: { darkWood: b, metal: m }, voxel: 0.009, tris: 900 };
  },

  comoda() { // frente pra -z
    const b = B(), m = B();
    bx(b, [0, 0.42, 0], [0.98, 0.72, 0.48], 0.008);
    bx(b, [0, 0.785, 0], [1.0, 0.03, 0.5], 0.008);
    for (const y of [0.3, 0.52]) bx(b, [0, y, -0.24], [0.96, 0.01, 0.03], 0.002, [0, 0, 0], 'sub');
    for (const y of [0.18, 0.41, 0.64]) for (const x of [-0.25, 0.25]) el(m, [x, y, -0.25], [0.015, 0.015, 0.015]);
    for (const x of [-0.44, 0.44]) for (const z of [-0.2, 0.2]) sg(b, [x, 0.06, z], [x, 0, z], 0.022, 0.015);
    return { size: [1.0, 0.8, 0.5], groups: { wood: b, metal: m }, voxel: 0.007, tris: 700 };
  },

  banheira() {
    const b = B(), m = B();
    bx(b, [0, 0.33, 0], [1.4, 0.5, 2.6], 0.12);
    bx(b, [0, 0.42, 0.05], [1.16, 0.6, 2.2], 0.16, [0, 0, 0], 'sub');
    for (const x of [-0.55, 0.55]) for (const z of [-1.1, 1.1]) {   // pés de garra
      el(m, [x, 0.05, z], [0.06, 0.05, 0.07]);
      sg(m, [x, 0.06, z], [x, 0.12, z * 0.98], 0.04, 0.05);
    }
    sg(m, [0, 0.58, -1.24], [0, 0.72, -1.24], 0.02);
    sg(m, [0, 0.72, -1.24], [0, 0.7, -1.1], 0.017, 0.013);
    return { size: [1.4, 0.6, 2.6], groups: { enamel: b, metal: m }, voxel: 0.01, tris: 1100, bump: 0.0012, bumpFreq: 5 };
  },

  pia() { // costas pra -z
    const b = B(), m = B();
    sg(b, [0, 0.02, -0.06], [0, 0.72, -0.06], 0.11, 0.075);
    el(b, [0, 0.03, -0.06], [0.15, 0.04, 0.13]);
    bx(b, [0, 0.82, 0], [0.58, 0.16, 0.44], 0.07);
    el(b, [0, 0.9, 0.03], [0.22, 0.12, 0.15], [0, 0, 0], 'sub');
    sg(m, [0, 0.9, -0.18], [0, 1.0, -0.18], 0.014);
    sg(m, [0, 1.0, -0.18], [0, 0.98, -0.08], 0.012, 0.009);
    for (const x of [-0.12, 0.12]) el(m, [x, 0.93, -0.18], [0.025, 0.02, 0.025]);
    return { size: [0.6, 1.0, 0.45], groups: { enamel: b, metal: m }, voxel: 0.006, tris: 700 };
  },

  vaso() { // caixa acoplada em -z
    const b = B();
    b.k = 0.03;
    sg(b, [0, 0, -0.02], [0, 0.3, 0.02], 0.12, 0.15);
    el(b, [0, 0.33, 0.06], [0.18, 0.11, 0.25]);
    b.k = 0.005;
    bx(b, [0, 0.465, 0.04], [0.38, 0.05, 0.5], 0.08);                    // tampa (o bilhete fica em cima)
    bx(b, [0, 0.63, -0.22], [0.42, 0.36, 0.16], 0.03);
    bx(b, [0, 0.82, -0.22], [0.45, 0.03, 0.18], 0.012);
    return { size: [0.45, 0.84, 0.6], groups: { enamel: b }, voxel: 0.006, tris: 600 };
  },

  estanteMetal() { // porão, 4 m
    const b = B();
    for (const x of [-0.27, 0.27]) for (const z of [-1.97, 0, 1.97]) bx(b, [x, 1.0, z], [0.035, 2.0, 0.035], 0.004);
    for (const y of [0.2, 0.7, 1.2, 1.7]) {
      bx(b, [0, y, 0], [0.58, 0.022, 3.98], 0.004);
      for (const x of [-0.28, 0.28]) bx(b, [x, y - 0.02, 0], [0.025, 0.05, 3.98], 0.003);
    }
    for (const z of [-1, 1]) sg(b, [0.27, 0.2, z * 1.95], [0.27, 1.7, z * 0.05], 0.009);
    return { size: [0.6, 2.0, 4.0], groups: { metal: b }, voxel: 0.012, tris: 900, bump: 0.0006 };
  },

  caixa() {
    const b = B(), t = B();
    bx(b, [0, 0.38, 0], [0.8, 0.76, 0.8], 0.012);
    bx(b, [-0.2, 0.775, 0], [0.4, 0.022, 0.78], 0.006, [0, 0, 0.12]);   // abas meio abertas
    bx(b, [0.2, 0.765, 0], [0.4, 0.022, 0.78], 0.006, [0, 0, -0.05]);
    el(b, [0.4, 0.5, 0.15], [0.06, 0.12, 0.1], [0, 0, 0], 'sub');        // amassados
    el(b, [-0.2, 0.2, -0.4], [0.12, 0.08, 0.04], [0, 0, 0], 'sub');
    bx(t, [0, 0.4, -0.401], [0.08, 0.6, 0.012], 0.003);                  // fita
    return { size: [0.8, 0.8, 0.8], groups: { cardboard: b, sheet: t }, voxel: 0.008, tris: 500, bump: 0.005, bumpFreq: 4 };
  },

  carro() { // hatch quadradão dos anos 90, frente pra +z
    const p = B(), gl = B(), rb = B(), mt = B(), fa = B(), la = B(), pl = B();
    p.k = 0.02;
    bx(p, [0, 0.58, 0], [1.6, 0.56, 3.8], 0.07);                       // carroceria
    bx(p, [0, 0.9, 1.45], [1.56, 0.1, 0.9], 0.05, [-0.06, 0, 0]);     // capô
    bx(p, [0, 1.39, -0.3], [1.44, 0.05, 1.86], 0.03);                  // teto
    for (const x of [-0.7, 0.7]) for (const [z, rx] of [[0.66, -0.5], [-0.2, 0], [-1.2, 0.35]]) bx(p, [x, 1.13, z], [0.06, 0.5, 0.07], 0.02, [rx, 0, 0]); // colunas
    for (const x of [-0.82, 0.82]) for (const z of [-1.22, 1.22]) sg(p, [x * 1.1, 0.32, z], [x * 0.7, 0.32, z], 0.38, 0.38, 'sub'); // caixas de roda
    bx(p, [0.82, 0.62, 0.3], [0.02, 0.01, 1.7], 0.003, [0, 0, 0], 'sub'); // vinco da porta
    bx(p, [-0.82, 0.62, 0.3], [0.02, 0.01, 1.7], 0.003, [0, 0, 0], 'sub');
    gl.k = 0.01;
    bx(gl, [0, 1.12, -0.28], [1.42, 0.46, 1.78], 0.03);                 // vidros
    bx(gl, [0, 1.11, 0.66], [1.4, 0.5, 0.06], 0.02, [-0.5, 0, 0]);      // para-brisa
    bx(gl, [0, 1.1, -1.21], [1.38, 0.46, 0.06], 0.02, [0.35, 0, 0]);    // vigia
    for (const x of [-0.72, 0.72]) for (const z of [-1.22, 1.22]) {
      sg(rb, [x - 0.1, 0.3, z], [x + 0.1, 0.3, z], 0.3, 0.3);          // pneus
      el(mt, [x * 1.13, 0.3, z], [0.02, 0.17, 0.17]);                   // calotas
    }
    bx(pl, [0, 0.38, 1.92], [1.62, 0.16, 0.12], 0.04);                  // para-choques
    bx(pl, [0, 0.38, -1.92], [1.62, 0.16, 0.12], 0.04);
    bx(pl, [0, 0.66, 1.91], [1.2, 0.12, 0.04], 0.01);                   // grade
    for (const x of [-0.6, 0.6]) {
      bx(fa, [x, 0.68, 1.9], [0.3, 0.14, 0.05], 0.015);                 // faróis
      bx(la, [x * 1.05, 0.7, -1.9], [0.22, 0.16, 0.04], 0.012);         // lanternas
    }
    sg(mt, [-0.82, 1.0, 0.6], [-0.95, 1.0, 0.58], 0.03);                // retrovisor
    return { size: [1.62, 1.42, 3.96], groups: { paint: p, glass: gl, rubber: rb, metal: mt, farol: fa, lanterna: la, darkPlastic: pl }, voxel: 0.014, tris: 2600, bump: 0.0015, bumpFreq: 4 };
  },

  bomba() { // bomba de combustível, frente pra +z
    const b = B(), r = B(), d = B(), rb = B(), m = B();
    bx(b, [0, 0.95, 0], [0.62, 1.5, 0.42], 0.03);
    bx(r, [0, 1.8, 0], [0.66, 0.24, 0.46], 0.03);                       // cabeçote colorido
    bx(d, [0, 1.35, 0.205], [0.46, 0.32, 0.02], 0.01);                  // visor
    bx(d, [0, 0.95, 0.205], [0.3, 0.2, 0.02], 0.01);                    // teclado
    bx(m, [0.33, 0.95, 0.05], [0.08, 0.18, 0.14], 0.01);                // suporte do bico
    sg(m, [0.36, 0.98, 0.1], [0.36, 0.86, 0.18], 0.02, 0.012);          // bico
    rb.k = 0.03;
    sg(rb, [0.33, 1.7, 0.0], [0.55, 1.2, 0.1], 0.018);                  // mangueira pendurada
    sg(rb, [0.55, 1.2, 0.1], [0.5, 0.5, 0.2], 0.018);
    sg(rb, [0.5, 0.5, 0.2], [0.37, 0.88, 0.14], 0.018);
    bx(m, [0, 0.1, 0], [1.4, 0.2, 0.9], 0.03);                          // ilha de concreto
    return { size: [1.4, 1.92, 0.9], groups: { enamel: b, paintRed: r, darkPlastic: d, rubber: rb, metal: m }, voxel: 0.01, tris: 900 };
  },

  arvore() { // árvore de beira de estrada, copa escura e pesada
    const t = B(), f = B();
    const r = rng(5);
    t.k = 0.05;
    sg(t, [0, 0, 0], [0.1, 3.2, 0.05], 0.22, 0.12);
    for (let i = 0; i < 5; i++) {
      const a = r() * 6.28, h = 2.0 + r() * 1.6;
      sg(t, [0.05, h, 0], [Math.cos(a) * 1.3, h + 0.8 + r(), Math.sin(a) * 1.3], 0.08, 0.04);
    }
    f.k = 0.25;
    for (let i = 0; i < 14; i++) {
      const a = r() * 6.28, rr = r() * 1.5, h = 3.2 + r() * 2.0;
      el(f, [Math.cos(a) * rr, h, Math.sin(a) * rr], [0.7 + r() * 0.5, 0.5 + r() * 0.4, 0.7 + r() * 0.5]);
    }
    return { size: [4, 6, 4], groups: { darkWood: t, folha: f }, voxel: 0.05, tris: 900, bump: 0.08, bumpFreq: 1.6, blend: 0.1 };
  },

  arvoreSeca() {
    const t = B();
    const r = rng(17);
    t.k = 0.04;
    const branch = (p, dir, len, rad, depth) => {
      const q = [p[0] + dir[0] * len, p[1] + dir[1] * len, p[2] + dir[2] * len];
      sg(t, p, q, rad, rad * 0.65);
      if (depth === 0 || rad < 0.03) return;
      for (let i = 0; i < 2 + (r() < 0.4 ? 1 : 0); i++) {
        const nd = [dir[0] + (r() - 0.5) * 1.3, dir[1] + 0.25, dir[2] + (r() - 0.5) * 1.3];
        const l = Math.hypot(...nd);
        branch(q, nd.map((x) => x / l), len * (0.6 + r() * 0.2), rad * 0.62, depth - 1);
      }
    };
    branch([0, 0, 0], [0.05, 1, 0], 2.2, 0.2, 4);
    return { size: [4, 6, 4], groups: { darkWood: t }, voxel: 0.025, tris: 1200, bump: 0.01, bumpFreq: 6 };
  },

  orelhao() { // orelhão laranja
    const s = B(), m = B(), d = B();
    s.k = 0.02;
    el(s, [0, 1.75, 0.05], [0.42, 0.55, 0.42]);
    el(s, [0, 1.72, 0.18], [0.36, 0.5, 0.42], [0, 0, 0], 'sub');
    bx(s, [0, 1.15, 0.4], [1, 0.4, 0.6], 0.01, [0, 0, 0], 'sub');
    sg(m, [0, 0, -0.2], [0, 1.25, -0.2], 0.04);
    bx(d, [0, 1.6, -0.25], [0.2, 0.34, 0.1], 0.02);                     // aparelho
    sg(d, [-0.07, 1.68, -0.18], [-0.07, 1.5, -0.17], 0.025);            // fone
    return { size: [0.9, 2.3, 0.9], groups: { paintOrange: s, metal: m, darkPlastic: d }, voxel: 0.01, tris: 700 };
  },

  tripe() { // tripé com filmadora (porão: onde o tio gravou a FITA 03), lente pra +z
    const m = B(), c = B();
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.3;
      sg(m, [0, 1.2, 0], [Math.sin(a) * 0.35, 0, Math.cos(a) * 0.35], 0.012);
    }
    sg(m, [0, 1.2, 0], [0, 1.32, 0], 0.02);
    bx(c, [0, 1.42, 0], [0.11, 0.13, 0.26], 0.02);
    sg(c, [0, 1.43, 0.12], [0, 1.43, 0.2], 0.04, 0.042);
    bx(c, [-0.06, 1.5, -0.08], [0.03, 0.04, 0.1], 0.01);
    return { size: [0.7, 1.55, 0.7], groups: { metal: m, darkPlastic: c }, voxel: 0.006, tris: 600 };
  },

  balcao() { // balcão da conveniência, cliente em +z
    const w = B(), t = B(), p = B();
    bx(w, [0, 0.5, 0], [2.4, 1.0, 0.6], 0.01);
    for (let i = 0; i < 6; i++) bx(w, [-1.2 + 0.2 + i * 0.4, 0.5, 0.3], [0.01, 0.9, 0.02], 0.002, [0, 0, 0], 'sub'); // ripas
    bx(t, [0, 1.02, 0], [2.5, 0.04, 0.68], 0.008);
    bx(p, [-0.7, 1.14, -0.05], [0.36, 0.2, 0.34], 0.02, [-0.2, 0, 0]);  // caixa registradora
    bx(p, [0.7, 1.22, -0.12], [0.36, 0.34, 0.3], 0.03);                // monitorzinho das câmeras
    return { size: [2.5, 1.4, 0.68], groups: { wood: w, metal: t, darkPlastic: p }, voxel: 0.008, tris: 800 };
  },

  revolver() { // .38 do tio, no referencial da mão: cano pra -z, cabo pra baixo
    const m = B(), w = B();
    m.k = 0.002;
    sg(m, [0, 0.013, -0.035], [0, 0.013, -0.175], 0.0085, 0.008);           // cano
    sg(m, [0, 0.001, -0.05], [0, 0.002, -0.165], 0.0072, 0.0065);           // capa do extrator
    sg(m, [0, 0.013, -0.176], [0, 0.013, -0.18], 0.006, 0.006, 'sub');       // boca do cano
    bx(m, [0, 0.024, -0.168], [0.004, 0.008, 0.012], 0.001);                // massa de mira
    sg(m, [0, 0.003, -0.038], [0, 0.003, 0.006], 0.021, 0.021);             // tambor
    for (let i = 0; i < 6; i++) {                                           // canaletas do tambor
      const a = (i / 6) * Math.PI * 2 + 0.5;
      sg(m, [Math.cos(a) * 0.022, 0.003 + Math.sin(a) * 0.022, -0.03], [Math.cos(a) * 0.022, 0.003 + Math.sin(a) * 0.022, -0.002], 0.0045, 0.0045, 'sub');
    }
    bx(m, [0, 0.004, 0.02], [0.019, 0.05, 0.05], 0.004);                    // armação
    bx(m, [0, 0.026, -0.014], [0.013, 0.008, 0.08], 0.003);                 // ponte de cima
    bx(m, [0, 0.031, 0.02], [0.004, 0.004, 0.02], 0.001, [0, 0, 0], 'sub');  // alça de mira
    sg(m, [0, 0.022, 0.04], [0, 0.036, 0.056], 0.0055, 0.004);              // cão
    for (let i = 0; i < 7; i++) {                                           // guarda-mato
      const a0 = Math.PI * (0.05 + (i / 7) * 0.95), a1 = Math.PI * (0.05 + ((i + 1) / 7) * 0.95);
      sg(m, [0, -0.02 - Math.sin(a0) * 0.02, 0.012 - Math.cos(a0) * 0.024], [0, -0.02 - Math.sin(a1) * 0.02, 0.012 - Math.cos(a1) * 0.024], 0.0028, 0.0028);
    }
    sg(m, [0, -0.018, 0.008], [0, -0.034, 0.016], 0.0032, 0.0025);         // gatilho
    w.k = 0.006;
    bx(w, [0, -0.045, 0.045], [0.03, 0.08, 0.036], 0.012, [-0.32, 0, 0]);   // cabo de madeira
    el(w, [0, -0.083, 0.06], [0.016, 0.012, 0.022], [-0.32, 0, 0]);
    for (let i = 0; i < 4; i++) bx(w, [0, -0.025 - i * 0.016, 0.03 + i * 0.006], [0.034, 0.003, 0.03], 0.001, [-0.32, 0, 0], 'sub'); // ranhuras
    return { size: [0.035, 0.14, 0.24], groups: { metal: m, wood: w }, voxel: 0.0014, tris: 1400, bump: 0.0002, bumpFreq: 120, smooth: 1 };
  },

  vcr() { // videocassete, frente pra +z
    const b = B(), d = B(), m = B();
    bx(b, [0, 0.045, 0], [0.42, 0.09, 0.3], 0.008);
    bx(b, [0, 0.06, 0.151], [0.2, 0.022, 0.01], 0.002, [0, 0, 0], 'sub');   // boca da fita
    bx(d, [0.12, 0.05, 0.152], [0.1, 0.025, 0.006], 0.002);                  // visor
    for (let i = 0; i < 5; i++) bx(m, [-0.17 + i * 0.026, 0.03, 0.152], [0.018, 0.01, 0.008], 0.002); // botões
    return { size: [0.42, 0.09, 0.3], groups: { darkPlastic: b, farol: d, metal: m }, voxel: 0.003, tris: 300 };
  },

  cacamba() { // caçamba de lixo do beco, frente pra +z
    const p = B(), m = B();
    p.k = 0.01;
    bx(p, [0, 0.62, 0], [1.9, 1.0, 1.1], 0.03);
    bx(p, [0, 0.7, 0], [1.8, 1.0, 1.0], 0.02, [0, 0, 0], 'sub');
    bx(p, [0, 1.15, -0.25], [1.95, 0.04, 0.6], 0.01, [-0.25, 0, 0]);         // tampa meio aberta
    for (const x of [-0.8, 0.8]) for (const z of [-0.45, 0.45]) sg(m, [x, 0.12, z], [x, 0.0, z], 0.05);
    el(p, [0.5, 0.85, 0.55], [0.2, 0.15, 0.04], [0, 0, 0], 'sub');           // amassado
    return { size: [1.95, 1.2, 1.1], groups: { paintGreen: p, rubber: m }, voxel: 0.012, tris: 700, bump: 0.003, bumpFreq: 5 };
  },

  poste() { // poste com luminária de vapor de sódio, braço pra +z
    const m = B(), l = B();
    sg(m, [0, 0, 0], [0, 6.2, 0], 0.09, 0.06);
    sg(m, [0, 6.0, 0], [0, 6.5, 1.2], 0.04);
    bx(m, [0, 6.48, 1.35], [0.25, 0.12, 0.5], 0.04);
    bx(l, [0, 6.41, 1.38], [0.2, 0.03, 0.4], 0.01);
    return { size: [0.3, 6.6, 1.6], groups: { metal: m, farol: l }, voxel: 0.02, tris: 300 };
  },

  bancadaPorao() {
    const b = B(), m = B();
    bx(b, [0, 0.87, 0], [1.6, 0.06, 0.8], 0.006);
    for (const x of [-0.72, 0.72]) for (const z of [-0.32, 0.32]) bx(b, [x, 0.42, z], [0.07, 0.84, 0.07], 0.006);
    bx(b, [0, 0.2, 0], [1.5, 0.03, 0.7], 0.004);
    for (const z of [-0.32, 0.32]) bx(b, [0, 0.7, z], [1.4, 0.08, 0.03], 0.004);
    bx(m, [0.7, 0.95, 0.38], [0.14, 0.1, 0.1], 0.01);                    // morsa
    sg(m, [0.7, 0.95, 0.44], [0.7, 0.95, 0.52], 0.012);
    sg(m, [0.62, 0.95, 0.52], [0.78, 0.95, 0.52], 0.008);
    return { size: [1.6, 0.9, 0.8], groups: { darkWood: b, metal: m }, voxel: 0.008, tris: 700 };
  },
};

function generateProp(name, def) {
  const t0 = Date.now();
  const dense = [];
  for (const [mat, b] of Object.entries(def.groups)) {
    if (!b.prims.length) continue;
    const field = buildField(b.prims, def.voxel, {
      seed: name.length * 31 + mat.length, blend: def.blend ?? 0.006,
      bump: def.bump ?? 0.0015, bumpFreq: def.bumpFreq ?? 10, wrinkle: 0.0005, wrinkleFreq: 45,
    });
    const mesh = surfaceNets(field);
    if (!mesh.tris.length) continue;
    orient(mesh, field);
    taubin(mesh, def.smooth ?? 2);
    dense.push([mat, mesh, field]);
  }
  const total = dense.reduce((s, [, m]) => s + m.tris.length / 3, 0);
  const out = { name, size: def.size, groups: [] };
  let nt = 0;
  for (const [mat, mesh, field] of dense) {
    const target = Math.max(80, Math.round((def.tris * mesh.tris.length) / 3 / total));
    const simple = simplify(mesh, target);
    orient(simple, field); // a redução às vezes vira triângulos do avesso
    const { pos: P, tris: T } = simple;
    const nf = T.length / 3;
    nt += nf;
    // normal de cada face + quais faces tocam cada vértice
    const fn = new Float64Array(nf * 3);
    const vf = Array.from({ length: P.length / 3 }, () => []);
    for (let f = 0; f < nf; f++) {
      const a = T[f * 3] * 3, b = T[f * 3 + 1] * 3, c = T[f * 3 + 2] * 3;
      const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
      const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
      fn[f * 3] = uy * vz - uz * vy; fn[f * 3 + 1] = uz * vx - ux * vz; fn[f * 3 + 2] = ux * vy - uy * vx;
      for (const v of [T[f * 3], T[f * 3 + 1], T[f * 3 + 2]]) vf[v].push(f);
    }
    const unit = (f) => { const l = Math.hypot(fn[f * 3], fn[f * 3 + 1], fn[f * 3 + 2]) || 1; return [fn[f * 3] / l, fn[f * 3 + 1] / l, fn[f * 3 + 2] / l]; };
    const g = { mat, positions: [], normals: [], uvs: [] };
    const r3 = (x) => Math.round(x * 1000) / 1000;
    for (let f = 0; f < nf; f++) {
      const n0 = unit(f);
      // UV em metros, projetada pelo eixo dominante da face (igual às caixas do cenário)
      const ax = Math.abs(n0[0]), ay = Math.abs(n0[1]), az = Math.abs(n0[2]);
      for (let k = 0; k < 3; k++) {
        const v = T[f * 3 + k];
        const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
        g.positions.push(r3(x), r3(y), r3(z));
        // normal suave, mas quebra nas quinas (> ~50°) pra móvel continuar parecendo móvel
        let sx = 0, sy = 0, sz = 0;
        for (const o of vf[v]) {
          const u = unit(o);
          if (u[0] * n0[0] + u[1] * n0[1] + u[2] * n0[2] > 0.64) { sx += fn[o * 3]; sy += fn[o * 3 + 1]; sz += fn[o * 3 + 2]; }
        }
        const l = Math.hypot(sx, sy, sz) || 1;
        g.normals.push(r3(sx / l), r3(sy / l), r3(sz / l));
        if (ay >= ax && ay >= az) g.uvs.push(r3(x), r3(z));
        else if (ax >= az) g.uvs.push(r3(z), r3(y));
        else g.uvs.push(r3(x), r3(y));
      }
    }
    out.groups.push(g);
  }
  fs.mkdirSync(path.join(OUT, 'moveis'), { recursive: true });
  fs.writeFileSync(path.join(OUT, 'moveis', `${name}.json`), JSON.stringify(out));
  console.log(`móvel ${name}: ${total} → ${nt} tri  (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
}


// =============================================================================
//  HUMANOS: Davi (2026), tio Osvaldo (1998) e Davi criança (1998)
//  Mesmo esqueleto pros três (o jogo anima tudo por código). Cor por vértice,
//  vinda da peça de roupa mais próxima: fica com cara de PS1 sem textura.
//  Esqueleto: hips > spine > chest > neck > head; chest > armL/R > elbowL/R;
//             hips > legL/R > kneeL/R. O modelo olha pra +z. L = lado -x.
// =============================================================================

const hex = (h) => [(h >> 16) & 255, (h >> 8) & 255, h & 255];

function humano(o) {
  const b = new Builder();
  const S = o.scale;              // escala do corpo
  const HS = o.headScale ?? S;    // criança tem cabeça proporcionalmente maior
  const L = { thigh: 0.44 * S, shin: 0.43 * S, ankle: 0.08 * S, upper: 0.29 * S, fore: 0.25 * S };
  const HIP_Y = L.ankle + L.shin + L.thigh;
  const C = o.colors;
  const skin = hex(C.skin), skinDark = hex(C.skinDark ?? C.skin);

  // --- quadril / pernas ---
  b.bone('hips', null, [0, HIP_Y, 0], [0, 0, 0]);
  b.push([0, HIP_Y, 0]);
  b.col = hex(C.pants);
  b.ell([0, 0, -0.005], [0.165 * S, 0.12 * S, 0.12 * S], 'hips');
  b.ell([0, -0.02 * S, 0.075 * S], [0.07 * S, 0.06 * S, 0.04 * S], 'hips');       // volume da frente da calça
  b.groove([0, 0.065 * S, 0], [0, 0, 0], 0.0035, 0.006, 0.2 * S);                // cós
  for (const [n, side] of [['L', -1], ['R', 1]]) {
    const hp = [0.095 * S * side, -0.03 * S, 0];
    b.push(hp);
    b.bone('leg' + n, 'hips', hp, [0, 0, 0]);
    b.col = hex(C.pants);
    b.ell([0, -0.12 * S, 0.005], [0.085 * S, 0.17 * S, 0.088 * S], 'leg' + n);
    b.limb(L.thigh, 0.078 * S, 0.056 * S, 'leg' + n);
    b.push([0, -L.thigh, 0]);
    b.bone('knee' + n, 'leg' + n, [0, -L.thigh, 0], [0, 0, 0]);
    b.ell([0, 0, 0.012], [0.056 * S, 0.06 * S, 0.056 * S], 'knee' + n);
    b.ell([0, -0.12 * S, -0.018], [0.058 * S, 0.13 * S, 0.06 * S], 'knee' + n); // panturrilha
    if (o.shorts) { b.col = skin; }
    b.limb(L.shin - 0.02 * S, 0.05 * S, 0.04 * S, 'knee' + n);
    b.groove([0, -L.shin + 0.075 * S, 0], [0, 0, 0], 0.003, 0.005, 0.065 * S);   // barra da calça
    if (o.socks) { b.col = hex(C.socks); b.seg([0, -L.shin + 0.1 * S, 0], [0, -L.shin + 0.02 * S, 0], 0.043 * S, 0.042 * S, 'knee' + n); }
    // pé
    b.col = hex(C.shoes);
    b.k = 0.02;
    b.box([0, -L.shin - L.ankle * 0.45, 0.05 * S], [0.1 * S, L.ankle * 1.05, 0.26 * S], 'knee' + n, 0.03 * S);
    b.box([0, -L.shin - L.ankle * 0.1, 0.13 * S], [0.08 * S, 0.035 * S, 0.1 * S], 'knee' + n, 0.02 * S); // peito do pé
    if (C.sole) { b.col = hex(C.sole); b.prio = 0.004; b.box([0, -L.shin - L.ankle * 0.88, 0.05 * S], [0.108 * S, 0.024 * S, 0.272 * S], 'knee' + n, 0.008); b.prio = 0; }
    b.groove([0, -L.shin - L.ankle * 0.72, 0.05 * S], [0, 0, 0], 0.0025, 0.004, 0.16 * S); // linha da sola
    b.k = null;
    b.pop(); b.pop();
  }

  // --- tronco ---
  const spinePos = [0, 0.1 * S, 0];
  b.push(spinePos);
  b.k = 0.024;
  b.bone('spine', 'hips', spinePos, [0, 0, 0]);
  b.col = hex(C.top);
  b.ell([0, 0.02 * S, 0.0], [0.16 * S, 0.13 * S, 0.11 * S], 'spine');
  if (o.belly) b.ell([0, 0.02 * S, 0.06 * S], [0.15 * S, 0.13 * S, 0.11 * S], 'spine');
  if (C.hem) {
    b.col = hex(C.hem);
    b.ell([0, -0.07 * S, 0], [0.175 * S, 0.045 * S, 0.125 * S], 'spine');
    b.groove([0, -0.045 * S, 0], [0, 0, 0], 0.003, 0.005, 0.2 * S);               // costura da barra
    b.col = hex(C.top);
  }
  const chestPos = [0, 0.2 * S, 0];
  const chestRot = [o.hunch ?? 0, 0, 0];
  b.push(chestPos, chestRot);
  b.bone('chest', 'spine', chestPos, chestRot);
  b.col = typeof C.topFn === 'function' ? C.topFn : hex(C.top);
  b.ell([0, 0.08 * S, 0.005], [0.18 * S, 0.17 * S, 0.12 * S], 'chest');
  b.ell([0, 0.2 * S, -0.01], [0.205 * S, 0.075 * S, 0.105 * S], 'chest');   // ombros
  for (const sd of [-1, 1]) b.ell([0.085 * sd * S, 0.13 * S, 0.07 * S], [0.075 * S, 0.06 * S, 0.05 * S], 'chest'); // peitoral
  b.ell([0, 0.12 * S, -0.075 * S], [0.15 * S, 0.1 * S, 0.05 * S], 'chest');     // escápulas
  b.groove([0, 0.25 * S, -0.005], [0, 0, 0], 0.003, 0.005, 0.075 * S);           // gola
  b.k = null;
  if (o.cardigan) {
    // camisa clara aparecendo no V do cardigã
    b.col = hex(C.shirt);
    b.prio = 0.01;
    b.ell([0, 0.12 * S, 0.1 * S], [0.06 * S, 0.11 * S, 0.035 * S], 'chest');
    b.col = hex(C.buttons);
    for (let i = 0; i < 4; i++) b.ell([0.055 * S, -0.02 * S + i * 0.06 * S, 0.12 * S], [0.008, 0.008, 0.006], 'chest');
  }
  if (o.hood) {
    b.col = hex(C.top);
    b.ell([0, 0.27 * S, -0.1 * S], [0.13 * S, 0.06 * S, 0.075 * S], 'chest', [0.3, 0, 0]); // capuz embolado
    b.col = hex(C.pocket ?? C.top);
    b.ell([0, -0.1 * S, 0.105 * S], [0.12 * S, 0.06 * S, 0.025 * S], 'chest');                // bolso canguru
    b.col = hex(C.strings ?? C.top);
    for (const s2 of [-1, 1]) b.seg([0.04 * s2 * S, 0.24 * S, 0.11 * S], [0.045 * s2 * S, 0.1 * S, 0.125 * S], 0.008, 0.007, 'chest');
  }

  // braços (relaxados, um pouco abertos)
  for (const [n, side] of [['L', -1], ['R', 1]]) {
    const sp = [0.19 * S * side, 0.19 * S, -0.01];
    const sr = [0, 0, 0.12 * side];
    b.push(sp, sr);
    b.bone('arm' + n, 'chest', sp, sr);
    b.col = hex(C.sleeve ?? C.top);
    b.ell([0, -0.02 * S, 0], [0.058 * S, 0.068 * S, 0.06 * S], 'arm' + n);
    b.limb(L.upper, 0.05 * S, 0.042 * S, 'arm' + n);
    const er = [-0.12, 0, 0];
    b.push([0, -L.upper, 0], er);
    b.bone('elbow' + n, 'arm' + n, [0, -L.upper, 0], er);
    b.ell([0, 0, 0], [0.042 * S, 0.045 * S, 0.042 * S], 'elbow' + n);
    if (o.shortSleeves) b.col = skin;
    b.limb(L.fore - 0.03 * S, 0.04 * S, 0.033 * S, 'elbow' + n);
    if (!o.shortSleeves) b.groove([0, -L.fore + 0.07 * S, 0], [0, 0, 0], 0.0025, 0.005, 0.05 * S); // punho
    if (o.cuffs) { b.col = hex(C.sleeve ?? C.top); b.seg([0, -L.fore + 0.06 * S, 0], [0, -L.fore + 0.025 * S, 0], 0.04 * S, 0.038 * S, 'elbow' + n); }
    // mão
    b.col = skin;
    b.push([0, -L.fore, 0]);
    b.k = 0.012;
    b.box([0, -0.045 * S, 0.004], [0.026 * S, 0.09 * S, 0.075 * S], 'elbow' + n, 0.012 * S, [0, 0, 0]);
    b.k = 0.006;
    for (let f = 0; f < 4; f++) {
      const z = -0.026 * S + f * 0.017 * S;
      b.seg([0, -0.085 * S, z], [0.006 * side, -0.15 * S + Math.abs(f - 1.5) * 0.008 * S, z + 0.004], 0.009 * S, 0.0075 * S, 'elbow' + n);
    }
    b.seg([0.004 * side, -0.03 * S, 0.035 * S], [0.012 * side, -0.075 * S, 0.06 * S], 0.011 * S, 0.008 * S, 'elbow' + n); // polegar
    b.k = null;
    b.pop(); b.pop(); b.pop();
  }

  // --- pescoço e cabeça ---
  const neckPos = [0, 0.245 * S, -0.01];
  const neckRot = [-(o.hunch ?? 0) * 0.6, 0, 0];
  b.push(neckPos, neckRot);
  b.bone('neck', 'chest', neckPos, neckRot);
  b.col = skin;
  b.seg([0, 0, 0], [0, 0.09 * HS, 0.01], 0.05 * HS, 0.045 * HS, 'neck');
  const headPos = [0, 0.09 * HS, 0.01];
  b.push(headPos);
  b.bone('head', 'neck', headPos, [0, 0, 0]);
  const H = HS;
  b.ell([0, 0.085 * H, -0.01 * H], [0.09 * H, 0.112 * H, 0.104 * H], 'head');                  // crânio
  b.col = skinDark;
  b.ell([0, 0.025 * H, 0.03 * H], [0.07 * H, 0.06 * H, 0.08 * H], 'head');                    // mandíbula (barba por fazer)
  b.col = skin;
  b.ell([0, 0.105 * H, 0.055 * H], [0.08 * H, 0.06 * H, 0.06 * H], 'head');                   // rosto
  b.k = 0.012;
  b.ell([0, 0.12 * H, 0.09 * H], [0.07 * H, 0.016 * H, 0.025 * H], 'head');                   // sobrancelha
  for (const s2 of [-1, 1]) {
    b.ell([0.05 * s2 * H, 0.08 * H, 0.08 * H], [0.025 * H, 0.016 * H, 0.02 * H], 'head');     // maçã do rosto
    b.ell([0.032 * s2 * H, 0.108 * H, 0.094 * H], [0.017 * H, 0.006 * H, 0.008 * H], 'head');  // pálpebra
    b.ell([0.008 * s2 * H, 0.068 * H, 0.122 * H], [0.004 * H, 0.004 * H, 0.006 * H], 'head', [0, 0, 0], 'sub'); // narina
  }
  b.ell([0, 0.052 * H, 0.104 * H], [0.024 * H, 0.008 * H, 0.009 * H], 'head');                // lábio de cima
  b.ell([0, 0.015 * H, 0.085 * H], [0.03 * H, 0.022 * H, 0.025 * H], 'head');                 // queixo
  b.seg([0, 0.11 * H, 0.1 * H], [0, 0.072 * H, 0.12 * H], 0.009 * H, 0.013 * H, 'head');      // nariz
  for (const s2 of [-1, 1]) {
    b.ell([0.09 * s2 * H, 0.09 * H, -0.005], [0.014 * H, 0.03 * H, 0.02 * H], 'head');         // orelhas
    b.ell([0.032 * s2 * H, 0.1 * H, 0.092 * H], [0.019 * H, 0.012 * H, 0.014 * H], 'head', [0, 0, 0], 'sub'); // órbitas
  }
  b.col = hex(0x1a1410);
  b.prio = 0.004;
  for (const s2 of [-1, 1]) b.ell([0.032 * s2 * H, 0.1 * H, 0.083 * H], [0.009 * H, 0.006 * H, 0.006 * H], 'head'); // olhos
  b.col = hex(C.lips ?? 0x7a4a40);
  b.ell([0, 0.04 * H, 0.1 * H], [0.022 * H, 0.006 * H, 0.008 * H], 'head');                  // boca
  b.prio = 0;
  b.k = null;
  // cabelo
  b.col = hex(C.hair);
  const r = rng(o.seed ?? 1);
  if (o.bald) {
    b.ell([0, 0.075 * H, -0.035 * H], [0.094 * H, 0.05 * H, 0.09 * H], 'head', [0.25, 0, 0]);  // coroa grisalha atrás/lados
    b.col = hex(C.mustache ?? C.hair);
    b.ell([0, 0.055 * H, 0.105 * H], [0.03 * H, 0.009 * H, 0.012 * H], 'head');                // bigode
  } else {
    b.ell([0, 0.135 * H, -0.02 * H], [0.097 * H, 0.075 * H, 0.105 * H], 'head');               // massa do cabelo
    b.ell([0, 0.17 * H, 0.03 * H], [0.08 * H, 0.04 * H, 0.08 * H], 'head', [-0.3, 0, 0]);
    b.k = 0.01;
    for (let i = 0; i < (o.messy ?? 9); i++) {                                                  // tufos bagunçados
      const a = r() * Math.PI * 2, el2 = 0.3 + r() * 0.9;
      const px = Math.cos(a) * 0.08 * H * Math.cos(el2), pz = Math.sin(a) * 0.09 * H * Math.cos(el2) - 0.01 * H;
      b.ell([px, 0.13 * H + Math.sin(el2) * 0.07 * H, pz], [0.03 * H, 0.018 * H, 0.04 * H], 'head', [r() - 0.5, a, r() - 0.5]);
    }
    b.ell([0.03 * H, 0.15 * H, 0.085 * H], [0.045 * H, 0.016 * H, 0.03 * H], 'head', [0.5, 0, 0.3]); // franja caindo
    b.k = null;
  }
  if (o.mustache && !o.bald) {
    b.col = hex(C.mustache ?? C.hair);
    b.ell([0, 0.055 * H, 0.105 * H], [0.032 * H, 0.01 * H, 0.013 * H], 'head');
  }
  if (o.cap) {
    b.col = hex(C.cap);
    b.prio = 0.012;
    b.ell([0, 0.16 * H, -0.005], [0.1 * H, 0.06 * H, 0.108 * H], 'head');                   // boné
    b.box([0, 0.14 * H, 0.11 * H], [0.16 * H, 0.012, 0.09 * H], 'head', 0.006, [-0.15, 0, 0]); // aba
    b.prio = 0;
  }
  if (o.glasses) {
    b.col = hex(0x2a2520);
    b.prio = 0.006;
    b.k = 0.003;
    for (const s2 of [-1, 1]) {
      const cx = 0.033 * s2 * H, cy = 0.1 * H, cz = 0.112 * H;
      for (let k = 0; k < 8; k++) {
        const a0 = (k / 8) * Math.PI * 2, a1 = ((k + 1) / 8) * Math.PI * 2;
        b.seg([cx + Math.cos(a0) * 0.022 * H, cy + Math.sin(a0) * 0.016 * H, cz], [cx + Math.cos(a1) * 0.022 * H, cy + Math.sin(a1) * 0.016 * H, cz], 0.0035, 0.0035, 'head');
      }
      b.seg([0.055 * s2 * H, 0.1 * H, 0.11 * H], [0.088 * s2 * H, 0.1 * H, 0.0], 0.0035, 0.0035, 'head'); // haste
    }
    b.seg([-0.011 * H, 0.103 * H, 0.115 * H], [0.011 * H, 0.103 * H, 0.115 * H], 0.0035, 0.0035, 'head');
    b.prio = 0;
    b.k = null;
  }
  b.pop(); b.pop(); // head, neck
  b.pop(); b.pop(); b.pop(); // chest, spine, hips
  return { b, meta: { height: o.height, shin: L.shin, ankle: L.ankle, hipY: HIP_Y } };
}

const HUMANOS = {
  davi: () => humano({
    scale: 1.0, height: 1.76, hood: true, cuffs: true, seed: 4, messy: 10,
    colors: {
      skin: 0xb48a6e, skinDark: 0x8f6c58, lips: 0x7d4c42, hair: 0x1d1813,
      top: 0x3c4038, hem: 0x34372f, pocket: 0x363a32, strings: 0xa8a294, sleeve: 0x3c4038,
      pants: 0x34425a, shoes: 0x9c968a, sole: 0x3a3632,
    },
  }),
  osvaldo: () => humano({
    scale: 0.97, height: 1.7, cardigan: true, belly: true, hunch: 0.22, bald: true, glasses: true, seed: 9, cuffs: true,
    colors: {
      skin: 0xc09a80, skinDark: 0xa8846e, hair: 0x8e8a84, mustache: 0x9a958c, lips: 0x8a5a50,
      top: 0x5b4632, sleeve: 0x5b4632, shirt: 0xb4ae98, buttons: 0x2a2018,
      pants: 0x57544e, shoes: 0x3e3026,
    },
  }),
  jair: () => humano({
    scale: 0.98, height: 1.72, belly: true, hunch: 0.12, mustache: true, cap: true, seed: 12, messy: 3, cuffs: true,
    colors: {
      skin: 0x9c7258, skinDark: 0x846048, hair: 0x9a968e, mustache: 0xb0aca4, lips: 0x6a4038,
      top: 0x3e5a7a, sleeve: 0x3e5a7a, hem: 0x34506e, cap: 0xa01c14,
      pants: 0x2a3040, shoes: 0x1c1a18, sole: 0x111111,
    },
  }),
  elias: () => humano({
    scale: 0.96, height: 1.68, glasses: true, mustache: true, hunch: 0.1, seed: 21, messy: 4, cuffs: true,
    colors: {
      skin: 0xb08a70, skinDark: 0x94705a, hair: 0x2a2622, mustache: 0x3a342e, lips: 0x7a4a40,
      top: 0x7a6a4a, hem: 0x6a5a3e, sleeve: 0x7a6a4a,
      pants: 0x3a3632, shoes: 0x241c16, sole: 0x161210,
    },
  }),
  daviCrianca: () => {
    const stripes = (p) => (Math.floor((p[1] - 0.6) / 0.045) % 2 === 0 ? [176, 52, 46] : [212, 202, 178]);
    return humano({
      scale: 0.66, headScale: 0.86, height: 1.22, shorts: true, socks: true, shortSleeves: true, seed: 2, messy: 8,
      colors: {
        skin: 0xc8a084, skinDark: 0xc49a7e, hair: 0x4a3322, lips: 0x9a5a50,
        top: 0xb0342e, topFn: stripes, sleeve: 0xb0342e,
        pants: 0x4a5a78, socks: 0xd8d4c8, shoes: 0x3b4a7a, sole: 0xe0dcd0,
      },
    });
  },
};
const HUMANO_OPTS = { voxel: 0.005, blend: 0.016, bump: 0.0012, bumpFreq: 14, wrinkle: 0.0007, wrinkleFreq: 55, targetTris: 5200, skin: true, smooth: 3, colors: true, ao: true, tint: 0.18, aoMin: 0.3 };

// node tools/gerar-modelos.mjs            -> gera tudo
// node tools/gerar-modelos.mjs inquilino  -> só o que começa com esse nome
const only = process.argv[2];
const want = (name) => !only || name.startsWith(only);
if (want('inquilino')) generate('inquilino', inquilino(), ENTITY);
const variants = ['normal', 'semBraco', 'semCabeca', 'alcancando', 'bracosAbertos'];
variants.forEach((v, i) => { if (want(`manequim_${v}`)) generate(`manequim_${v}`, manequim(v), { ...MANEQUIM, seed: 3 + i }); });
for (const [name, fn] of Object.entries(PROPS)) if (want(name) || only === 'moveis') generateProp(name, fn());
for (const [name, fn] of Object.entries(HUMANOS)) if (want(name) || only === 'humanos') {
  const { b, meta } = fn();
  generate(name, b, { ...HUMANO_OPTS, meta, seed: name.length });
}
