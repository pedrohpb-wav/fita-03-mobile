import * as THREE from 'three';

/**
 * Texturas "foto barata": cada uma é pintada pixel a pixel imitando o material de verdade
 * (veio de madeira, mancha de umidade, rejunte encardido...), depois reduzida pra baixa
 * resolução com cara de JPEG velho (cores quantizadas + borrão de croma em blocos).
 *
 * Pra usar foto de verdade no lugar: tire a foto, reduza pra 64x64 num editor,
 * salve em public/textures/ e troque a função por `new THREE.TextureLoader().load(url)`.
 */

// --- Ruído determinístico (sempre gera as mesmas texturas) -------------------

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Value noise que repete nas bordas (textura sem emenda). */
class Noise {
  private g: Float32Array;
  constructor(seed: number, private p = 16) {
    const r = rng(seed);
    this.g = new Float32Array(p * p);
    for (let i = 0; i < p * p; i++) this.g[i] = r();
  }
  get(x: number, y: number): number {
    const p = this.p;
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const fx = x - x0;
    const fy = y - y0;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const m = (v: number) => ((v % p) + p) % p;
    const a = this.g[m(y0) * p + m(x0)];
    const b = this.g[m(y0) * p + m(x0 + 1)];
    const c = this.g[m(y0 + 1) * p + m(x0)];
    const d = this.g[m(y0 + 1) * p + m(x0 + 1)];
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  }
  /** fbm com frequência inteira (pra continuar sem emenda). u,v em 0..1 */
  fbm(u: number, v: number, freq: number, oct = 4): number {
    let sum = 0;
    let amp = 0.5;
    let f = freq;
    let norm = 0;
    for (let i = 0; i < oct; i++) {
      sum += this.get(u * f, v * f) * amp;
      norm += amp;
      amp *= 0.5;
      f *= 2;
    }
    return sum / norm;
  }
}

type RGB = [number, number, number];
const clamp = (x: number, a = 0, b = 255) => Math.max(a, Math.min(b, x));
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const mul = (a: RGB, k: number): RGB => [a[0] * k, a[1] * k, a[2] * k];
const smooth = (e0: number, e1: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

// --- Pipeline: pinta grande → reduz → "estraga" como JPEG -----------------------

function paint(size: number, fn: (u: number, v: number, x: number, y: number) => RGB): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const img = g.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [r, gg, b] = fn(x / size, y / size, x, y);
      const i = (y * size + x) * 4;
      img.data[i] = clamp(r);
      img.data[i + 1] = clamp(gg);
      img.data[i + 2] = clamp(b);
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return c;
}

function crunch(src: HTMLCanvasElement, out: number, seed: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = out;
  const g = c.getContext('2d')!;
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  g.drawImage(src, 0, 0, out, out);
  const img = g.getImageData(0, 0, out, out);
  const d = img.data;
  const r = rng(seed);

  // Croma em blocos 4x4 (o borrão de cor típico de JPEG barato)
  const B = 4;
  for (let by = 0; by < out; by += B) {
    for (let bx = 0; bx < out; bx += B) {
      let cr = 0, cg = 0, cb = 0, n = 0;
      for (let y = by; y < by + B; y++) for (let x = bx; x < bx + B; x++) {
        const i = (y * out + x) * 4;
        cr += d[i]; cg += d[i + 1]; cb += d[i + 2]; n++;
      }
      cr /= n; cg /= n; cb /= n;
      const al = 0.299 * cr + 0.587 * cg + 0.114 * cb;
      for (let y = by; y < by + B; y++) for (let x = bx; x < bx + B; x++) {
        const i = (y * out + x) * 4;
        const l = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        // mantém o brilho do pixel, puxa a cor pra média do bloco
        d[i] = d[i] * 0.45 + (cr - al + l) * 0.55;
        d[i + 1] = d[i + 1] * 0.45 + (cg - al + l) * 0.55;
        d[i + 2] = d[i + 2] * 0.45 + (cb - al + l) * 0.55;
      }
    }
  }
  // Poucas cores + granulado de sensor
  const levels = 22;
  for (let i = 0; i < d.length; i += 4) {
    const n = (r() - 0.5) * 10;
    for (let k = 0; k < 3; k++) d[i + k] = clamp(Math.round(((d[i + k] + n) / 255) * levels) / levels * 255);
  }
  g.putImageData(img, 0, 0);
  return c;
}

const cache = new Map<string, THREE.Texture>();

function make(name: string, out: number, fn: (u: number, v: number, x: number, y: number) => RGB): THREE.Texture {
  const hit = cache.get(name);
  if (hit) return hit;
  let seed = 0;
  for (const ch of name) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
  const tex = new THREE.CanvasTexture(crunch(paint(128, fn), out, seed));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestMipmapLinearFilter;
  cache.set(name, tex);
  return tex;
}

// --- As texturas ---------------------------------------------------------------

const N = (seed: number, p = 16) => new Noise(seed, p);

/** Reboco pintado, com mancha de umidade escorrendo e sujeira no rodapé. (cobre 2m x 2.8m) */
function plaster(): THREE.Texture {
  const a = N(1), b = N(2), c = N(3, 32);
  return make('plaster', 64, (u, v) => {
    const base: RGB = [178, 170, 150];
    let col = mul(base, 0.82 + 0.3 * a.fbm(u, v, 4));
    // escorridos de umidade descendo do teto
    const streak = c.fbm(u, v * 0.15, 16, 2);
    const wet = smooth(0.55, 0.75, streak) * (1 - v) * 0.9;
    col = mix(col, [118, 104, 78], wet * 0.6);
    // manchas grandes
    col = mix(col, [140, 125, 95], smooth(0.6, 0.72, b.fbm(u, v, 2)) * 0.5);
    // rodapé encardido
    col = mix(col, [70, 62, 50], smooth(0.85, 1.0, v) * 0.6);
    // rachadura fina, só em alguns trechos
    const crackZone = b.fbm(u + 0.7, v, 2, 2) > 0.62;
    const crack = crackZone && Math.abs(c.fbm(u, v, 4, 3) - 0.5) < 0.0035 ? 0.6 : 1;
    return mul(col, crack);
  });
}

/** Papel de parede anos 70 desbotado, descascando. (cobre 2m x 2.8m) */
function wallpaper(): THREE.Texture {
  const a = N(11), b = N(12), c = N(13, 32);
  return make('wallpaper', 64, (u, v) => {
    // listras + motivo de losango
    const stripe = Math.floor(u * 8) % 2 === 0;
    let col: RGB = stripe ? [138, 132, 98] : [122, 118, 86];
    const fx = (u * 8) % 1;
    const fy = (v * 10) % 1;
    const dia = Math.abs(fx - 0.5) + Math.abs(fy - 0.5);
    if (dia < 0.32 && dia > 0.2) col = [96, 84, 60];
    if (dia < 0.08) col = [150, 98, 70];
    // amarelado e sujo
    col = mix(col, [150, 130, 80], a.fbm(u, v, 3) * 0.35);
    col = mul(col, 0.85 + 0.25 * b.fbm(u, v, 6));
    // escorrido
    const wet = smooth(0.58, 0.75, c.fbm(u, v * 0.15, 16, 2)) * (1 - v);
    col = mix(col, [90, 78, 55], wet * 0.55);
    // descascado: aparece o reboco
    const peel = b.fbm(u + 0.3, v, 3, 3);
    if (peel > 0.71) col = mul([170, 162, 142], 0.8 + 0.2 * a.fbm(u, v, 12));
    else if (peel > 0.695) col = [70, 60, 45]; // borda do rasgo
    col = mix(col, [60, 52, 40], smooth(0.86, 1.0, v) * 0.55);
    return col;
  });
}

/** Assoalho de taco/tábua corrida, gasto. (cobre 1.5m x 1.5m) */
function woodFloor(): THREE.Texture {
  const a = N(21), b = N(22, 32), r = rng(23);
  const tones = Array.from({ length: 8 }, () => 0.75 + r() * 0.45);
  const joints = Array.from({ length: 8 }, () => r());
  return make('woodFloor', 64, (u, v) => {
    const row = Math.floor(v * 8);
    const fv = (v * 8) % 1;
    const uu = (u + joints[row]) % 1;
    const warp = a.fbm(uu, v, 2) * 4;
    const grain = 0.5 + 0.5 * Math.sin((fv * 3 + warp) * Math.PI * 6 + b.fbm(uu, v, 8) * 6);
    let col = mix([92, 58, 34], [134, 90, 52], grain * 0.6);
    col = mul(col, tones[row] * (0.85 + 0.2 * b.fbm(uu, v, 16, 2)));
    if (fv < 0.07 || uu < 0.012) col = [30, 20, 12]; // frestas
    col = mix(col, [70, 60, 50], smooth(0.62, 0.8, a.fbm(u, v, 3)) * 0.4); // desgaste
    return col;
  });
}

/** Madeira escura de móvel (cobre 1m) */
function furnitureWood(name: string, base: RGB): THREE.Texture {
  const a = N(31), b = N(32, 32);
  return make(name, 64, (u, v) => {
    const warp = a.fbm(u, v, 2) * 3;
    const grain = 0.5 + 0.5 * Math.sin((u * 6 + warp) * Math.PI * 5 + b.fbm(u, v, 8) * 4);
    let col = mix(mul(base, 0.7), base, grain);
    col = mul(col, 0.85 + 0.25 * b.fbm(u, v, 16, 2));
    col = mix(col, [180, 170, 150], smooth(0.7, 0.8, a.fbm(u, v, 5)) * 0.25); // poeira
    return col;
  });
}

/** Porta de madeira com almofadas (mapeia a porta inteira). */
function doorTex(): THREE.Texture {
  const a = N(41), b = N(42, 32);
  return make('door', 64, (u, v) => {
    const warp = a.fbm(u, v, 2) * 3;
    const grain = 0.5 + 0.5 * Math.sin((u * 3 + warp) * Math.PI * 8);
    let col = mix([60, 38, 24], [92, 60, 36], grain * 0.7);
    col = mul(col, 0.85 + 0.25 * b.fbm(u, v, 12, 2));
    // duas almofadas (painéis rebaixados)
    for (const [y0, y1] of [[0.08, 0.45], [0.55, 0.92]]) {
      const inX = u > 0.15 && u < 0.85;
      const inY = v > y0 && v < y1;
      if (inX && inY) {
        const edge = Math.min(u - 0.15, 0.85 - u, v - y0, y1 - v);
        if (edge < 0.02) col = mul(col, v - y0 < 0.02 || u - 0.15 < 0.02 ? 0.55 : 1.35);
        else col = mul(col, 0.92);
      }
    }
    col = mix(col, [40, 34, 28], smooth(0.9, 1, v) * 0.5);
    return col;
  });
}

/** Azulejo creme da cozinha 15cm com rejunte encardido. (cobre 0.9m) */
function kitchenTile(): THREE.Texture {
  const a = N(51), r = rng(52);
  const vary = Array.from({ length: 36 }, () => 0.9 + r() * 0.15);
  const cracked = Math.floor(r() * 36);
  return make('kitchenTile', 64, (u, v) => {
    const tx = Math.floor(u * 6);
    const ty = Math.floor(v * 6);
    const fx = (u * 6) % 1;
    const fy = (v * 6) % 1;
    const grout = fx < 0.06 || fy < 0.06;
    if (grout) return mul([70, 64, 52], 0.8 + 0.4 * a.fbm(u, v, 16, 2));
    let col = mul([196, 188, 160], vary[ty * 6 + tx]);
    col = mix(col, [150, 130, 90], smooth(0.55, 0.8, a.fbm(u, v, 4)) * 0.4);
    if (ty * 6 + tx === cracked && Math.abs(fx - fy * 0.7 - 0.2) < 0.02) col = [60, 55, 45];
    // reflexo do esmalte
    col = mul(col, 1 + 0.12 * smooth(0.6, 0.9, 1 - Math.abs(fx - 0.3) - Math.abs(fy - 0.3)));
    return col;
  });
}

/** Pastilha verde-água do banheiro anos 70. (cobre 0.6m) */
function bathTile(): THREE.Texture {
  const a = N(61), r = rng(62);
  const vary = Array.from({ length: 144 }, () => 0.85 + r() * 0.25);
  return make('bathTile', 64, (u, v) => {
    const tx = Math.floor(u * 12);
    const ty = Math.floor(v * 12);
    const fx = (u * 12) % 1;
    const fy = (v * 12) % 1;
    if (fx < 0.12 || fy < 0.12) return mul([58, 62, 56], 0.8 + 0.4 * a.fbm(u, v, 8, 2));
    let col = mul([104, 150, 140], vary[ty * 12 + tx]);
    col = mix(col, [80, 90, 60], smooth(0.6, 0.85, a.fbm(u, v, 3)) * 0.5); // mofo
    return col;
  });
}

/** Teto de gesso com manchas de infiltração em anel. (cobre 3m) */
function ceiling(): THREE.Texture {
  const a = N(71), b = N(72, 32);
  return make('ceiling', 64, (u, v) => {
    let col = mul([150, 146, 136], 0.85 + 0.25 * b.fbm(u, v, 16, 2));
    const s = a.fbm(u, v, 2);
    const ring = Math.abs(s - 0.62) < 0.015;
    col = mix(col, [120, 100, 70], smooth(0.66, 0.78, s) * 0.5);
    if (ring && s > 0.6) col = mul(col, 0.8);
    return col;
  });
}

/** Tecido de sofá velho (cobre 0.6m). */
function fabric(): THREE.Texture {
  const a = N(81), b = N(82, 32);
  return make('fabric', 64, (u, v, x, y) => {
    const weave = ((x >> 1) + (y >> 1)) % 2 ? 1.06 : 0.94;
    let col = mul([96, 74, 58], weave * (0.85 + 0.25 * b.fbm(u, v, 8)));
    // estampa xadrez apagada
    if (Math.floor(u * 4) % 2 === Math.floor(v * 4) % 2) col = mul(col, 0.88);
    col = mix(col, [60, 48, 34], smooth(0.62, 0.78, a.fbm(u, v, 3)) * 0.6); // mancha
    return col;
  });
}

/** Metal pintado com ferrugem (cobre 1m). */
function rustyMetal(): THREE.Texture {
  const a = N(91), b = N(92, 32);
  return make('metal', 64, (u, v) => {
    let col = mul([84, 88, 90], 0.85 + 0.2 * b.fbm(u * 0.2, v, 16, 2)); // escovado vertical
    const rust = a.fbm(u, v, 4);
    col = mix(col, [120, 62, 30], smooth(0.58, 0.72, rust));
    col = mix(col, [70, 36, 18], smooth(0.7, 0.8, rust) * 0.7);
    return col;
  });
}

/** Esmalte branco amarelado (geladeira, pia, banheira, bancada) (cobre 1m). */
function enamel(): THREE.Texture {
  const a = N(101), b = N(102, 32);
  return make('enamel', 64, (u, v) => {
    let col = mul([202, 196, 178], 0.9 + 0.12 * b.fbm(u, v, 6));
    col = mix(col, [180, 160, 110], smooth(0.55, 0.8, a.fbm(u, v, 3)) * 0.4);
    const chip = a.fbm(u + 0.5, v, 8, 2);
    if (chip > 0.8) col = [70, 50, 35];         // lascado
    else if (chip > 0.775) col = [140, 80, 40]; // ferrugem em volta
    return col;
  });
}

/** Caixa de papelão com fita adesiva (mapeia cada face). */
function cardboard(): THREE.Texture {
  const a = N(111), b = N(112, 32);
  return make('cardboard', 64, (u, v, x) => {
    let col = mul([150, 118, 78], 0.88 + 0.2 * b.fbm(u, v, 8));
    col = mul(col, x % 4 < 1 ? 0.95 : 1); // ondulado
    if (v > 0.44 && v < 0.56) col = mix(col, [176, 150, 100], 0.6); // fita
    if (Math.abs(v - 0.44) < 0.008 || Math.abs(v - 0.56) < 0.008) col = mul(col, 0.8);
    col = mix(col, [90, 70, 45], smooth(0.62, 0.8, a.fbm(u, v, 3)) * 0.5); // umidade
    // rabisco de caneta
    if (u > 0.2 && u < 0.6 && Math.abs(v - 0.25 - Math.sin(u * 40) * 0.03) < 0.012) col = [30, 30, 35];
    return col;
  });
}

/** Terra com mato ralo (cobre 3m). */
function dirt(): THREE.Texture {
  const a = N(121), b = N(122, 32), r = rng(123);
  return make('dirt', 64, (u, v) => {
    let col = mul([52, 44, 34], 0.7 + 0.5 * b.fbm(u, v, 16, 3));
    col = mix(col, [44, 58, 30], smooth(0.5, 0.7, a.fbm(u, v, 4)) * 0.8); // mato
    if (r() < 0.01) col = [100, 96, 88]; // pedrinha
    return col;
  });
}

/** Tapete persa gasto (mapeia o tapete inteiro). */
function rug(): THREE.Texture {
  const a = N(131);
  return make('rug', 64, (u, v) => {
    const du = Math.abs(u - 0.5);
    const dv = Math.abs(v - 0.5);
    const edge = Math.max(du, dv);
    let col: RGB = [110, 32, 28];
    if (edge > 0.44) col = [60, 30, 26];
    else if (edge > 0.4) col = [160, 120, 70];
    else if (edge > 0.36) col = [40, 40, 70];
    const med = du + dv;
    if (med < 0.22 && med > 0.17) col = [170, 130, 80];
    if (med < 0.1) col = [40, 40, 70];
    if (((u * 20) | 0) % 3 === 0 && ((v * 20) | 0) % 3 === 0 && edge < 0.36 && med > 0.22) col = [150, 60, 40];
    col = mix(col, [120, 100, 80], smooth(0.55, 0.75, a.fbm(u, v, 4)) * 0.6); // desgaste
    return col;
  });
}

/** Lençol/colchão manchado. */
function sheet(): THREE.Texture {
  const a = N(141), b = N(142, 32);
  return make('sheet', 64, (u, v) => {
    let col = mul([168, 162, 146], 0.85 + 0.2 * b.fbm(u, v, 6));
    col = mul(col, 0.97 + 0.03 * Math.sin((u + a.fbm(u, v, 2)) * 40)); // amassado
    col = mix(col, [140, 120, 80], smooth(0.68, 0.8, a.fbm(u, v, 3)) * 0.5);
    return col;
  });
}

/** Plástico do manequim: bege com riscos e emenda. */
function mannequinSkin(): THREE.Texture {
  const a = N(151), b = N(152, 32);
  return make('mannequin', 32, (u, v) => {
    let col = mul([196, 176, 152], 0.88 + 0.15 * b.fbm(u, v, 8));
    col = mix(col, [120, 100, 80], smooth(0.7, 0.85, a.fbm(u, v, 4)) * 0.3);
    if (Math.abs(u - 0.5) < 0.015) col = mul(col, 0.8); // emenda do molde
    return col;
  });
}

/** Plástico escuro de TV/monitor/câmera. */
function darkPlastic(): THREE.Texture {
  const b = N(161, 32);
  return make('darkPlastic', 32, (u, v) => mul([36, 35, 32], 0.85 + 0.3 * b.fbm(u, v, 12, 2)));
}

/** Papel de bilhete com letra à mão. */
function notePaper(): THREE.Texture {
  const a = N(171), r = rng(172);
  return make('note', 64, (u, v) => {
    let col = mul([212, 202, 176], 0.92 + 0.1 * a.fbm(u, v, 4));
    col = mix(col, [170, 140, 90], smooth(0.65, 0.8, a.fbm(u, v, 2)) * 0.5);
    // linhas de escrita (rabisco de caneta azul)
    const line = Math.floor(v * 10);
    const fv = (v * 10) % 1;
    const len = 0.6 + ((line * 37) % 10) / 30;
    if (line > 0 && line < 9 && u > 0.08 && u < len && Math.abs(fv - 0.5 - Math.sin(u * 90 + line) * 0.15) < 0.12 && r() > 0.3) col = [40, 45, 90];
    return col;
  });
}

// --- Materiais prontos --------------------------------------------------------

/**
 * Material com textura. `tile` = quantos metros a textura cobre (largura, altura).
 * O Level usa isso pra calcular as UVs pelo tamanho real de cada caixa.
 */
function mat(map: THREE.Texture, tile: [number, number] | null, roughness = 0.9, metalness = 0): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ map, roughness, metalness });
  m.userData.tile = tile;
  return m;
}

export function createMaterials() {
  return {
    plaster: mat(plaster(), [2, 2.8], 0.95),
    wallpaper: mat(wallpaper(), [2, 2.8], 0.95),
    woodFloor: mat(woodFloor(), [1.5, 1.5], 0.85),
    kitchenTile: mat(kitchenTile(), [0.9, 0.9], 0.5),
    bathTile: mat(bathTile(), [0.6, 0.6], 0.45),
    ceiling: mat(ceiling(), [3, 3], 1),
    wood: mat(furnitureWood('wood', [118, 82, 50]), [1, 1], 0.85),
    darkWood: mat(furnitureWood('darkWood', [70, 46, 30]), [1, 1], 0.8),
    door: mat(doorTex(), null, 0.8),
    fabric: mat(fabric(), [0.6, 0.6], 1),
    metal: mat(rustyMetal(), [1, 1], 0.6, 0.4),
    enamel: mat(enamel(), [1, 1], 0.35),
    cardboard: mat(cardboard(), null, 0.95),
    dirt: mat(dirt(), [3, 3], 1),
    rug: mat(rug(), null, 1),
    sheet: mat(sheet(), [1.5, 2.1], 1),
    mannequin: mat(mannequinSkin(), null, 0.55),
    darkPlastic: mat(darkPlastic(), null, 0.5),
    note: mat(notePaper(), null, 1),
  };
}
export type Materials = ReturnType<typeof createMaterials>;

/**
 * UVs pelo tamanho real: cada face da caixa recebe UV em metros (posição no mundo),
 * então a textura tem a mesma densidade em tudo e emenda certinho entre pedaços de parede.
 */
export function applyWorldUV(geo: THREE.BufferGeometry, offset: THREE.Vector3, tile: [number, number]): void {
  const pos = geo.attributes.position;
  const nor = geo.attributes.normal;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) + offset.x;
    const y = pos.getY(i) + offset.y;
    const z = pos.getZ(i) + offset.z;
    const nx = Math.abs(nor.getX(i));
    const ny = Math.abs(nor.getY(i));
    let u: number;
    let v: number;
    if (ny > 0.5) { u = x; v = z; }          // topo / base
    else if (nx > 0.5) { u = z; v = y; }     // faces viradas pra x
    else { u = x; v = y; }                   // faces viradas pra z
    uv.setXY(i, u / tile[0], v / tile[1]);
  }
  uv.needsUpdate = true;
}

// --- Lá fora: estrada, concreto do posto, mato -----------------------------

function asphalt(): THREE.Texture {
  const a = N(201), b = N(202, 32), r = rng(203);
  return make('asphalt', 64, (u, v) => {
    let col = mul([46, 46, 48], 0.75 + 0.45 * b.fbm(u, v, 16, 3));
    col = mix(col, [30, 30, 32], smooth(0.55, 0.7, a.fbm(u, v, 3)) * 0.7);     // remendo
    if (Math.abs(a.fbm(u, v, 6) - 0.5) < 0.012) col = mul(col, 0.55);          // rachadura
    if (r() < 0.02) col = [90, 88, 84];                                         // pedrisco
    return col;
  });
}

function concrete(): THREE.Texture {
  const a = N(211), b = N(212, 32), r = rng(213);
  return make('concrete', 64, (u, v) => {
    let col = mul([128, 124, 116], 0.8 + 0.35 * b.fbm(u, v, 16, 3));
    col = mix(col, [70, 62, 52], smooth(0.58, 0.75, a.fbm(u, v, 4)) * 0.8);   // mancha de óleo
    if (u < 0.02 || v < 0.02) col = mul(col, 0.6);                              // junta da placa
    if (r() < 0.006) col = [60, 58, 54];
    return col;
  });
}

function grass(): THREE.Texture {
  const a = N(221), b = N(222, 32), r = rng(223);
  return make('grass', 64, (u, v) => {
    let col = mul([38, 48, 26], 0.6 + 0.6 * b.fbm(u, v, 16, 3));
    col = mix(col, [58, 50, 36], smooth(0.5, 0.7, a.fbm(u, v, 4)) * 0.7);      // terra
    if (r() < 0.05) col = mul(col, 1.5);                                        // folha seca
    return col;
  });
}

export function createExteriorMaterials() {
  const flat = (color: number, roughness = 0.8, metalness = 0, emissive = 0) => {
    const m = new THREE.MeshStandardMaterial({ color, roughness, metalness, emissive });
    m.userData.tile = null;
    return m;
  };
  return {
    asphalt: mat(asphalt(), [4, 4], 0.95),
    concrete: mat(concrete(), [3, 3], 0.85),
    grass: mat(grass(), [3, 3], 1),
    paint: flat(0x5a1818, 0.45, 0.2),
    paintRed: flat(0xa01c14, 0.5),
    paintOrange: flat(0xc8661a, 0.55),
    paintGreen: flat(0x2a4a30, 0.7),
    wetAsphalt: (() => { const m = mat(asphalt(), [4, 4], 0.35); (m as THREE.MeshStandardMaterial).metalness = 0.25; return m; })(),
    glass: flat(0x07090b, 0.12, 0.6),
    rubber: flat(0x0c0c0c, 0.95),
    farol: flat(0x99907a, 0.3, 0, 0x000000),
    lanterna: flat(0x4a0808, 0.3, 0, 0x000000),
    folha: flat(0x16210f, 1),
    lineYellow: flat(0xb89a2a, 0.9),
  };
}
