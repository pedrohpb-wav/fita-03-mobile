import * as THREE from 'three';
import { createMaterials, createExteriorMaterials, applyWorldUV } from './Textures';
import { Door } from './Level';
import { NavGrid } from './Nav';
import type { CamSpot } from './Phone';
import { drawScrawl, WALL_FONT, onHandFonts } from './Scrawl';

/**
 * CAPÍTULO 2 · VÍDEO CENTRAL — a locadora do seu Elias, em Santa Rita.
 *
 * Fica longe da casa (x ≈ -200) e só liga quando o capítulo 2 começa.
 * Coordenadas locais: frente da loja em z = +8 (rua pra +z), fundos em z = -8 (beco).
 *
 *            RUA QUINZE (z 14..20)                       ← carro, poste de sódio
 *   ─────────── calçada (z 8..12.5) ──────────────
 *   FARMÁCIA │ [vitrine] [PORTA DE AÇO] [vitrine] │ passagem │ BAR DO ZÉ
 *            │   SALÃO: estantes de VHS          │ lateral  │
 *            │   balcão + parede de TVs (leste)  │ (x 6..8) │
 *            ├──────── cortina "SÓ FUNCIONÁRIOS" ┤          │
 *            │ corredor dos fundos               │          │
 *            │ ESCRITÓRIO │ DEPÓSITO │ SALA DE CÓPIAS        │
 *   ─────────┴────────── porta dos fundos (cadeado) ─────────┘
 *                         BECO (caçamba, câmera)
 */

export const LOC = new THREE.Vector3(-200, 0, 0);

interface PropData {
  groups: { mat: string; positions: number[]; normals: number[]; uvs: number[] }[];
}

export interface Locadora {
  /** pontos (mundo) usados pela história: interações, câmera de cinema, atores */
  spots: Record<string, THREE.Vector3>;
  /** câmeras velhas da loja (entram no celular quando a energia volta) */
  storeCams: CamSpot[];
  nav: NavGrid;
  rebuildNav(): void;
  backDoor: Door;
  copyDoor: Door;
  padlock: THREE.Object3D;
  breakPadlock(): void;
  /** porta de aço: 0 fechada, 1 aberta */
  shutter: { progress: number; set(p: number): void };
  setActive(on: boolean): void;
  setPower(on: boolean): void;
  /** 'memoria': 1987/1998, tudo aceso e novo */
  setMemory(on: boolean): void;
  setTvs(mode: 'off' | 'static' | 'feed' | 'bars', feed?: THREE.Texture): void;
  hideProp(id: string): void;
  props: Record<string, THREE.Object3D>;
  /** dentro da loja? (sem chuva, outra neblina) */
  inside(p: THREE.Vector3): boolean;
  room(p: THREE.Vector3): 'rua' | 'beco' | 'salao' | 'corredor' | 'escritorio' | 'deposito' | 'copias' | 'passagem';
  update(dt: number, time: number, player: THREE.Vector3): void;
}

export function buildLocadora(scene: THREE.Scene, colliders: THREE.Box3[], shootables: THREE.Object3D[]): Locadora {
  const M = { ...createMaterials(), ...createExteriorMaterials() } as unknown as Record<string, THREE.Material>;
  const O = LOC;
  const root = new THREE.Group();
  root.visible = false;
  scene.add(root);
  const W = (x: number, y: number, z: number) => new THREE.Vector3(O.x + x, y, O.z + z);
  const myColliders: THREE.Box3[] = [];
  const addCol = (b: THREE.Box3) => { colliders.push(b); myColliders.push(b); return b; };
  const lights: THREE.Light[] = [];
  const props: Record<string, THREE.Object3D> = {};

  // --- ferramentas ---------------------------------------------------------
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material, solid = true, shoot = false) => {
    const geo = new THREE.BoxGeometry(w, h, d);
    const tile = (mat.userData as { tile?: [number, number] | null }).tile;
    if (tile) applyWorldUV(geo, W(x, y, z), tile);
    const m = new THREE.Mesh(geo, mat);
    m.position.copy(W(x, y, z));
    root.add(m);
    if (solid) { m.updateMatrixWorld(); addCol(new THREE.Box3().setFromObject(m)); }
    if (shoot || solid) shootables.push(m);
    return m;
  };
  const plane = (w: number, d: number, x: number, y: number, z: number, mat: THREE.Material, faceDown = false) => {
    const geo = new THREE.PlaneGeometry(w, d);
    const tile = (mat.userData as { tile?: [number, number] | null }).tile;
    if (tile) {
      const uv = geo.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * w + x) / tile[0], (uv.getY(i) * d + z) / tile[1]);
    }
    const p = new THREE.Mesh(geo, mat);
    p.rotation.x = faceDown ? Math.PI / 2 : -Math.PI / 2;
    p.position.copy(W(x, y, z));
    root.add(p);
    return p;
  };
  const pic = (draw: (g: CanvasRenderingContext2D, w: number, h: number) => void, w: number, h: number, px = 128, basic = false) => {
    const c = document.createElement('canvas');
    c.width = px;
    c.height = Math.max(8, Math.round((px * h) / w));
    draw(c.getContext('2d')!, c.width, c.height);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.magFilter = THREE.NearestFilter;
    const mat = basic ? new THREE.MeshBasicMaterial({ map: t }) : new THREE.MeshStandardMaterial({ map: t, roughness: 0.85 });
    return new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  };
  const place = (o: THREE.Object3D, x: number, y: number, z: number, rotY = 0) => {
    o.position.copy(W(x, y, z));
    o.rotation.y = rotY;
    root.add(o);
    return o;
  };
  const light = (l: THREE.Light, x: number, y: number, z: number) => {
    l.position.copy(W(x, y, z));
    root.add(l);
    lights.push(l);
    return l;
  };
  const cache = new Map<string, Promise<PropData>>();
  const prop = (name: string, x: number, y: number, z: number, rotY = 0, scale: [number, number, number] = [1, 1, 1]) => {
    const g = new THREE.Group();
    g.scale.set(...scale);
    place(g, x, y, z, rotY);
    let pr = cache.get(name);
    if (!pr) {
      pr = fetch(`/models/gerados/moveis/${name}.json`).then((r) => {
        if (!r.ok) throw new Error(name);
        return r.json() as Promise<PropData>;
      });
      cache.set(name, pr);
    }
    pr.then((d) => {
      for (const grp of d.groups) {
        const mat = M[grp.mat] ?? M.wood;
        const tile = (mat.userData as { tile?: [number, number] | null }).tile ?? [1, 1];
        const uv = new Float32Array(grp.uvs.length);
        for (let i = 0; i < uv.length; i += 2) { uv[i] = grp.uvs[i] / tile[0] + x * 0.13; uv[i + 1] = grp.uvs[i + 1] / tile[1]; }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(grp.positions, 3));
        geo.setAttribute('normal', new THREE.Float32BufferAttribute(grp.normals, 3));
        geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
        g.add(new THREE.Mesh(geo, mat));
      }
    }).catch(() => g.add(new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), M.metal)));
    return g;
  };
  const solidBox = (x0: number, z0: number, x1: number, z1: number, h = 2.4) =>
    addCol(new THREE.Box3(W(Math.min(x0, x1), 0, Math.min(z0, z1)), W(Math.max(x0, x1), h, Math.max(z0, z1))));

  const H = 3.2; // pé-direito
  const T = 0.2; // parede

  // --- RUA ------------------------------------------------------------------
  plane(80, 9, 0, 0.0, 17, M.wetAsphalt);
  for (let x = -38; x < 40; x += 6) plane(2.6, 0.14, x, 0.006, 17, M.lineYellow);
  plane(80, 4.5, 0, 0.12, 10.25, M.concrete);                                   // calçada
  box(80, 0.12, 0.2, 0, 0.06, 12.45, M.concrete, false);                         // meio-fio
  // poças (espelham a luz do poste)
  const puddleMat = new THREE.MeshStandardMaterial({ color: 0x0a0c10, roughness: 0.05, metalness: 0.9 });
  for (const [x, z, s] of [[-3, 15.5, 2.2], [4, 18, 1.6], [-9, 10.6, 1.2], [1.5, 11.4, 0.9], [8, 16.4, 2.6]]) {
    const p = new THREE.Mesh(new THREE.CircleGeometry(s, 14), puddleMat);
    p.rotation.x = -Math.PI / 2;
    p.scale.y = 0.55;
    p.position.copy(W(x, z > 12.5 ? 0.008 : 0.128, z));
    root.add(p);
  }
  // limites da rua (não dá pra ir embora a pé)
  solidBox(-30, 21, 30, 21.3);
  solidBox(-30.3, 8, -30, 21);
  solidBox(30, 8, 30.3, 21);
  // poste de sódio (laranja), bem na frente da loja
  prop('poste', -6.5, 0.12, 12.2, Math.PI);
  light(new THREE.PointLight(0xff9a3a, 18, 22, 1.5), -6.5, 6.2, 10.9);
  // vizinhos: farmácia (oeste) e bar (leste), fechados
  box(24, 6, 16, -18.2, 3, 0, M.plaster);
  box(12, 6, 16, 14.1, 3, 0, M.plaster);
  const facade = (title: string, color: string, x: number, w: number) => {
    const s = pic((g, cw, ch) => {
      g.fillStyle = color; g.fillRect(0, 0, cw, ch);
      g.fillStyle = '#e8e0cc'; g.font = `bold ${ch * 0.6}px Arial`; g.textAlign = 'center';
      g.fillText(title, cw / 2, ch * 0.76);
    }, w, 0.7, 256);
    s.position.copy(W(x, 3.6, 8.02));
    root.add(s);
    // porta de aço fechada, pichada
    const sh = pic((g, cw, ch) => {
      for (let y = 0; y < ch; y += 3) { g.fillStyle = y % 6 ? '#6a6c6e' : '#4e5052'; g.fillRect(0, y, cw, 3); }
      g.fillStyle = 'rgba(40,40,40,.5)'; g.fillRect(0, ch * 0.7, cw, ch * 0.3);
    }, w * 0.8, 2.6, 96);
    sh.position.copy(W(x, 1.3, 8.02));
    root.add(sh);
  };
  facade('FARMÁCIA POPULAR', '#2a6a4a', -12, 6);
  facade('BAR DO ZÉ', '#7a2a1a', 13, 6);

  // --- A LOJA: casca ------------------------------------------------------------
  plane(12, 16, 0, 0.01, 0, M.kitchenTile);
  const ceil = plane(12, 16, 0, H, 0, M.ceiling, true);
  ceil.name = 'teto';
  box(12.4, 0.3, 16.4, 0, H + 0.15, 0, M.plaster, false);
  box(T, H, 16, -6, H / 2, 0, M.plaster);                                         // parede oeste
  box(T, H, 16, 6, H / 2, 0, M.plaster);                                          // parede leste
  // frente (z = 8): vitrines + porta de aço no meio (x -1.6..1.6)
  for (const s of [-1, 1]) {
    box(4.4, 1.0, T, s * 3.8, 0.5, 8, M.plaster);
    const glass = new THREE.Mesh(new THREE.BoxGeometry(4.4, H - 1.2, 0.04), new THREE.MeshStandardMaterial({ color: 0x1a2228, transparent: true, opacity: 0.35, roughness: 0.05, metalness: 0.7 }));
    glass.position.copy(W(s * 3.8, 1.0 + (H - 1.2) / 2, 8));
    root.add(glass);
    solidBox(s * 1.6, 7.9, s * 6, 8.1, 3);
    box(4.4, 0.2, T, s * 3.8, H - 0.1, 8, M.plaster, false);
  }
  box(3.2, H - 2.6, T, 0, 2.6 + (H - 2.6) / 2, 8, M.plaster, false);           // sobre a porta de aço
  // letreiro (neon apagado; acende com a energia)
  const neonMat = new THREE.MeshBasicMaterial({ color: 0x301018 });
  const neon = pic((g, cw, ch) => {
    g.fillStyle = '#121212'; g.fillRect(0, 0, cw, ch);
    g.strokeStyle = '#ffffff'; g.lineWidth = ch * 0.06;
    g.font = `italic bold ${ch * 0.5}px Arial`; g.textAlign = 'center';
    g.strokeText('VÍDEO CENTRAL', cw / 2, ch * 0.66);
  }, 6, 0.9, 256, true);
  (neon.material as THREE.MeshBasicMaterial).color = neonMat.color;
  neon.position.copy(W(0, H + 0.55, 8.15));
  root.add(neon);
  box(6.4, 1.0, 0.12, 0, H + 0.55, 8.08, M.darkPlastic, false);
  const neonLight = light(new THREE.PointLight(0xff3a6a, 0, 8, 2), 0, H + 0.4, 9) as THREE.PointLight;
  // cartazes por dentro do vidro (quem passa na rua vê)
  const poster = (title: string, sub: string, bg: string, fg: string, drawArt: (g: CanvasRenderingContext2D, w: number, h: number) => void) =>
    pic((g, w, h) => {
      g.fillStyle = bg; g.fillRect(0, 0, w, h);
      drawArt(g, w, h);
      g.fillStyle = fg; g.font = `bold ${w * 0.13}px Impact, Arial Black, sans-serif`; g.textAlign = 'center';
      g.fillText(title, w / 2, h * 0.86);
      g.font = `${w * 0.06}px Arial`; g.fillText(sub, w / 2, h * 0.95);
      g.fillStyle = 'rgba(255,240,200,0.12)'; g.fillRect(0, 0, w, h * 0.04);                    // desbotado em cima
    }, 0.68, 1.0, 96);
  const posters = [
    poster('O INQUILINO', 'ELE NÃO PAGA. ELE NÃO SAI.', '#0a0a0a', '#e8e0cc', (g, w, h) => {
      g.fillStyle = '#1a1a1a'; g.fillRect(w * 0.15, h * 0.1, w * 0.7, h * 0.62);
      g.fillStyle = '#000'; g.beginPath(); g.ellipse(w * 0.5, h * 0.34, w * 0.14, h * 0.1, 0, 0, 7); g.fill(); // cabeça
      g.fillRect(w * 0.32, h * 0.4, w * 0.36, h * 0.32);                                                    // corcova
      g.fillStyle = '#fff'; g.fillRect(w * 0.45, h * 0.32, 2, 2); g.fillRect(w * 0.54, h * 0.32, 2, 2);
    }),
    poster('PRAIA DOS MORTOS 2', 'AGORA É PESSOAL', '#3a6a9a', '#ffd040', (g, w, h) => {
      g.fillStyle = '#e0c080'; g.fillRect(0, h * 0.55, w, h * 0.25);
      g.fillStyle = '#5a8a3a'; g.fillRect(w * 0.4, h * 0.3, w * 0.2, h * 0.3);
    }),
    poster('KARATÊ NA PERIFERIA', 'FAIXA PRETA, CORAÇÃO DE OURO', '#8a1a1a', '#fff', (g, w, h) => {
      g.fillStyle = '#f0e0d0'; g.fillRect(w * 0.42, h * 0.2, w * 0.16, h * 0.45);
      g.fillStyle = '#111'; g.fillRect(w * 0.42, h * 0.45, w * 0.16, h * 0.04);
    }),
    poster('FÉRIAS NO ESPAÇO', 'PRA TODA A FAMÍLIA', '#1a1a4a', '#7af0ff', (g, w, h) => {
      g.fillStyle = '#fff'; for (let i = 0; i < 30; i++) g.fillRect(Math.random() * w, Math.random() * h * 0.7, 1, 1);
      g.fillStyle = '#c0c0c0'; g.beginPath(); g.ellipse(w * 0.5, h * 0.4, w * 0.25, h * 0.06, 0, 0, 7); g.fill();
    }),
  ];
  posters.forEach((p, i) => {
    const s = i < 2 ? -1 : 1;
    p.position.copy(W(s * (2.6 + (i % 2) * 1.4), 1.9, 7.88));
    p.rotation.y = Math.PI;
    root.add(p);
  });
  props.posterInquilino = posters[0];

  // porta de aço (sobe ao abrir)
  const shutterGroup = new THREE.Group();
  const shutterMesh = pic((g, cw, ch) => {
    for (let y = 0; y < ch; y += 4) { g.fillStyle = y % 8 ? '#7a7c7e' : '#5a5c5e'; g.fillRect(0, y, cw, 4); }
    g.fillStyle = '#2a2a2a'; g.fillRect(cw * 0.45, ch * 0.92, cw * 0.1, ch * 0.04);
    drawScrawl(g, 'VOLTA', cw * 0.1, ch * 0.4, { font: WALL_FONT, size: ch * 0.12, color: '#1a1a1a', panic: 0.6, passes: 1 });
  }, 3.2, 2.6, 128);
  shutterMesh.position.y = 1.3;
  shutterGroup.add(shutterMesh);
  const shutterBack = shutterMesh.clone();
  shutterBack.rotation.y = Math.PI;
  shutterGroup.add(shutterBack);
  place(shutterGroup, 0, 0, 8.0);
  const shutterCol = addCol(new THREE.Box3(W(-1.6, 0, 7.9), W(1.6, 2.6, 8.1)));
  const shutter = {
    progress: 0,
    set(p: number) {
      this.progress = Math.max(0, Math.min(1, p));
      shutterGroup.position.y = this.progress * 2.3;
      if (this.progress > 0.75) shutterCol.makeEmpty();
      else shutterCol.set(W(-1.6, 0, 7.9), W(1.6, 2.6, 8.1));
    },
  };
  // manivela da porta de aço, por dentro
  const crank = new THREE.Group();
  const crankBox = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.3, 0.12), M.metal);
  const crankArm = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, 0.25), M.metal);
  crankArm.position.z = -0.14;
  crank.add(crankBox, crankArm);
  place(crank, 1.85, 1.2, 7.85);
  props.manivela = crank;

  // --- SALÃO ------------------------------------------------------------------
  // fitas: lombadas coloridas numa textura por prateleira
  const spines = (seed: number, special = false) => {
    let s2 = seed;
    const rr = () => { s2 = (s2 * 16807) % 2147483647; return s2 / 2147483647; };
    return pic((g, cw, ch) => {
      g.fillStyle = '#0a0a0a'; g.fillRect(0, 0, cw, ch);
      let x = 0;
      const pal = ['#1a1a1a', '#e8e0cc', '#2050a0', '#a02020', '#d0a020', '#206030', '#602080', '#f0f0f0'];
      while (x < cw) {
        const w = 5 + Math.floor(rr() * 4);
        g.fillStyle = pal[Math.floor(rr() * pal.length)];
        g.fillRect(x, ch * (0.05 + rr() * 0.08), w - 1, ch);
        g.fillStyle = 'rgba(255,255,255,0.5)';
        g.fillRect(x + 1, ch * 0.3, w - 3, 2);
        if (rr() < 0.3) { g.fillStyle = '#ffcc00'; g.fillRect(x + 1, ch * 0.8, w - 3, 3); } // etiqueta "LANÇAMENTO"
        x += w;
      }
      if (special) { g.fillStyle = '#000'; g.fillRect(cw * 0.7, 0, 8, ch); }
    }, 1.9, 0.26, 128);
  };
  const gondola = (x: number, z0: number, len: number, sides: number[], label: string, seed: number) => {
    box(0.6, 1.75, len, x, 0.875, z0 + len / 2, M.darkWood);
    for (const side of sides) {
      for (let lv = 0; lv < 4; lv++) {
        const y = 0.35 + lv * 0.38;
        box(0.18, 0.02, len, x + side * 0.39, y - 0.01, z0 + len / 2, M.wood, false);
        for (let k = 0; k < Math.ceil(len / 1.9); k++) {
          const sp = spines(seed + lv * 13 + k * 7 + (side > 0 ? 100 : 0));
          sp.position.copy(W(x + side * 0.305, y + 0.14, z0 + 0.95 + k * 1.9));
          sp.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
          if (z0 + 0.95 + k * 1.9 + 0.95 <= z0 + len + 0.01) root.add(sp);
        }
      }
    }
    // placa do gênero pendurada
    const sign = pic((g, cw, ch) => {
      g.fillStyle = '#d8d0b8'; g.fillRect(0, 0, cw, ch);
      g.fillStyle = label === 'TERROR' ? '#901010' : '#1a3a7a';
      g.font = `bold ${ch * 0.62}px Arial Black, Arial`; g.textAlign = 'center';
      g.fillText(label, cw / 2, ch * 0.75);
    }, 1.2, 0.3, 128);
    sign.position.copy(W(x, 2.5, z0 + len / 2));
    sign.rotation.y = Math.PI / 2;
    root.add(sign);
    const sign2 = sign.clone();
    sign2.rotation.y = -Math.PI / 2;
    sign2.position.x -= 0.01;
    root.add(sign2);
  };
  gondola(-5.55, 1.2, 5.7, [1], 'TERROR', 11);          // parede oeste
  gondola(-2.6, 2.0, 3.8, [-1, 1], 'AÇÃO', 23);
  gondola(0.2, 2.0, 3.8, [-1, 1], 'COMÉDIA', 37);
  gondola(5.55, 3.2, 3.7, [-1], 'LANÇAMENTOS', 51);     // parede leste
  // a fita "O INQUILINO", escondida atrás das outras na prateleira de terror (lá embaixo)
  const caseMat = new THREE.MeshStandardMaterial({ color: 0x0c0c0c, roughness: 0.5 });
  const vhsCase = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.2, 0.11), caseMat);
  place(vhsCase, -5.2, 0.46, 2.1);
  props.fitaInquilino = vhsCase;
  // balcão + caixa registradora; a parede de TVs atrás (de frente pra loja)
  prop('balcao', 3.7, 0, 1.55, 0);
  solidBox(2.45, 1.2, 4.95, 1.9, 1.1);
  const tvScreens: THREE.Mesh[] = [];
  const tvStatic = staticTexture();
  for (let i = 0; i < 6; i++) {
    const cx = 2.7 + (i % 3) * 0.72, cy = 1.25 + Math.floor(i / 3) * 0.6;
    prop('tv', cx, cy - 0.27, 0.45, 0, [0.82, 0.88, 0.9]);
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.38), new THREE.MeshBasicMaterial({ color: 0x050505, map: tvStatic.texture }));
    place(scr, cx, cy + 0.02, 0.69);
    tvScreens.push(scr);
  }
  box(2.4, 0.9, 0.55, 3.4, 0.45, 0.45, M.darkWood);                               // móvel das TVs
  const tvGlow = light(new THREE.PointLight(0x9ab0c8, 0, 5, 2), 3.4, 1.6, 1.3) as THREE.PointLight;
  // livro de locação em cima do balcão
  const ledger = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.04, 0.24), new THREE.MeshStandardMaterial({ color: 0x3a1a12, roughness: 0.8 }));
  place(ledger, 3.0, 1.06, 1.5, 0.2);
  props.livro = ledger;
  // aviso clássico
  const aviso = pic((g, cw, ch) => {
    g.fillStyle = '#f0e8d0'; g.fillRect(0, 0, cw, ch);
    g.fillStyle = '#a01010'; g.font = `bold ${ch * 0.2}px Arial`; g.textAlign = 'center';
    g.fillText('SEJA GENTIL,', cw / 2, ch * 0.3);
    g.fillText('REBOBINE!', cw / 2, ch * 0.55);
    g.fillStyle = '#222'; g.font = `${ch * 0.11}px Arial`;
    g.fillText('multa: R$ 0,50 por dia de atraso', cw / 2, ch * 0.82);
  }, 0.6, 0.4, 128);
  aviso.position.copy(W(5.88, 1.8, 2.0));
  aviso.rotation.y = -Math.PI / 2;
  root.add(aviso);
  // lâmpadas do salão
  const tube = new THREE.MeshBasicMaterial({ color: 0x1a1a1a });
  const tubes: THREE.Mesh[] = [];
  for (const [x, z] of [[-2.5, 5], [2.5, 5], [0, 2]]) {
    const t = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.05, 0.12), tube);
    place(t, x, H - 0.03, z);
    tubes.push(t);
  }
  const salaoLights = [
    light(new THREE.PointLight(0xe8f0ff, 0, 9, 1.6), -2.5, H - 0.3, 5),
    light(new THREE.PointLight(0xe8f0ff, 0, 9, 1.6), 2.5, H - 0.3, 3.5),
  ] as THREE.PointLight[];

  // divisória (z = 0) com a passagem "SÓ FUNCIONÁRIOS" (x -0.6..0.6), cortina de tiras
  box(5.4, H, T, -3.3, H / 2, 0, M.plaster);
  box(5.4, H, T, 3.3, H / 2, 0, M.plaster);
  box(1.2, H - 2.2, T, 0, 2.2 + (H - 2.2) / 2, 0, M.plaster, false);
  for (let i = 0; i < 8; i++) {
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(0.15, 2.1), new THREE.MeshStandardMaterial({ color: 0x5a1010, transparent: true, opacity: 0.85, side: THREE.DoubleSide }));
    place(strip, -0.52 + i * 0.15, 1.05, 0.02);
    strip.rotation.y = (Math.random() - 0.5) * 0.3;
  }
  const placa = pic((g, cw, ch) => {
    g.fillStyle = '#e0d8c0'; g.fillRect(0, 0, cw, ch);
    g.fillStyle = '#222'; g.font = `bold ${ch * 0.45}px Arial`; g.textAlign = 'center';
    g.fillText('SÓ FUNCIONÁRIOS', cw / 2, ch * 0.68);
  }, 1.0, 0.18, 128);
  placa.position.copy(W(0, 2.45, 0.12));
  root.add(placa);

  // --- FUNDOS ---------------------------------------------------------------------
  // corredor: z -1.6..0; paredes dos quartos em z = -1.6 com vãos
  const back = -1.6;
  box(2.4, H, T, -4.8, H / 2, back, M.plaster);                                    // escritório: vão x -3.6..-2.6
  box(1.4, H, T, -1.9, H / 2, back, M.plaster);
  box(0.7, H, T, -0.85, H / 2, back, M.plaster);                                   // depósito: vão x -0.5..0.5
  box(0.7, H, T, 0.85, H / 2, back, M.plaster);
  box(1.8, H, T, 2.1, H / 2, back, M.plaster);                                     // cópias: vão x 3.0..4.0
  box(2.0, H, T, 5.0, H / 2, back, M.plaster);
  for (const [x, w] of [[-3.1, 1.0], [0, 1.0], [3.5, 1.0]]) box(w, H - 2.2, T, x, 2.2 + (H - 2.2) / 2, back, M.plaster, false);
  box(T, H, 6.4, -1.2, H / 2, -4.8, M.plaster);                                    // escritório | depósito
  box(T, H, 6.4, 1.2, H / 2, -4.8, M.plaster);                                     // depósito | cópias
  // parede do fundo (z = -8) com a porta dos fundos no depósito (x -0.5..0.5)
  box(5.5, H, T, -3.25, H / 2, -8, M.plaster);
  box(5.5, H, T, 3.25, H / 2, -8, M.plaster);
  box(1.0, H - 2.1, T, 0, 2.1 + (H - 2.1) / 2, -8, M.plaster, false);
  const corrLight = light(new THREE.PointLight(0xffe0b0, 0, 7, 1.8), 0, H - 0.3, -0.8) as THREE.PointLight;

  // portas: dos fundos (abre pra dentro do depósito) e da sala de cópias (abre pra dentro dela)
  const backDoor = new Door(O.x - 0.5, O.z - 8, 1.0, 'x', -Math.PI / 2, M.door ?? M.darkWood, scene);
  backDoor.pivot.removeFromParent();
  root.add(backDoor.pivot);
  addCol(backDoor.collider);
  const copyDoor = new Door(O.x + 3.0, O.z + back, 1.0, 'x', Math.PI / 2, M.metal, scene);
  copyDoor.pivot.removeFromParent();
  root.add(copyDoor.pivot);
  addCol(copyDoor.collider);
  // teclado numérico na parede ao lado da sala de cópias
  const keypad = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.16, 0.03), M.darkPlastic);
  place(keypad, 4.25, 1.3, back + 0.12);
  const keyLed = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.02, 0.01), new THREE.MeshBasicMaterial({ color: 0x400000 }));
  place(keyLed, 4.25, 1.4, back + 0.14);
  props.teclado = keypad;
  props.tecladoLed = keyLed;

  // cadeado com corrente, por fora da porta dos fundos (atirar nele abre)
  const padlock = new THREE.Group();
  const lockBody = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.1, 0.04), new THREE.MeshStandardMaterial({ color: 0x8a7a40, metalness: 0.7, roughness: 0.35 }));
  const chain = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.012, 4, 10), M.metal);
  chain.position.y = 0.08;
  padlock.add(lockBody, chain);
  place(padlock, 0.38, 1.05, -8.14);
  shootables.push(padlock);
  props.cadeado = padlock;

  // ESCRITÓRIO DO ELIAS (x -6..-1.2, z -8..-1.6)
  prop('mesaEscritorio', -3.6, 0, -6.6, Math.PI, [0.7, 1, 0.8]);
  solidBox(-4.45, -6.95, -2.75, -6.25, 0.8);
  prop('cadeiraEscritorio', -3.6, 0, -5.7, Math.PI + 0.3);
  prop('arquivo', -5.6, 0, -4.2, 0, [1, 1, 0.6]);
  solidBox(-5.85, -4.7, -5.35, -3.7);
  // quadro de energia
  const breaker = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.55, 0.1), M.metal);
  place(breaker, -1.45, 1.5, -2.4, -Math.PI / 2);
  props.quadro = breaker;
  // foto da inauguração e calendário de 2003
  const foto = pic((g, cw, ch) => {
    g.fillStyle = '#c8a070'; g.fillRect(0, 0, cw, ch);
    g.fillStyle = '#5a3a2a'; g.fillRect(cw * 0.1, ch * 0.2, cw * 0.8, ch * 0.5);
    g.fillStyle = '#e8d8a0'; g.font = `bold ${ch * 0.11}px Arial`; g.textAlign = 'center';
    g.fillText('VÍDEO CENTRAL', cw / 2, ch * 0.15);
    g.fillStyle = '#2a1a12'; g.fillRect(cw * 0.45, ch * 0.35, cw * 0.1, ch * 0.35);   // o Elias na porta
    g.fillStyle = '#000'; g.fillRect(cw * 0.8, ch * 0.28, cw * 0.06, ch * 0.42);      // ...e mais alguém na vitrine
    g.fillStyle = '#ff8a20'; g.font = `bold ${ch * 0.09}px monospace`;
    g.fillText("'87 09 12", cw * 0.7, ch * 0.92);
  }, 0.5, 0.38, 128);
  foto.position.copy(W(-5.88, 1.7, -5.0));
  foto.rotation.y = Math.PI / 2;
  root.add(foto);
  const cal = pic((g, cw, ch) => {
    g.fillStyle = '#e8e0cc'; g.fillRect(0, 0, cw, ch);
    g.fillStyle = '#204080'; g.fillRect(0, 0, cw, ch * 0.16);
    g.fillStyle = '#fff'; g.font = `bold ${ch * 0.1}px Arial`; g.fillText('NOVEMBRO 2003', 6, ch * 0.12);
    g.fillStyle = '#333'; g.font = `${ch * 0.07}px Arial`;
    for (let d = 1; d <= 30; d++) {
      const i = d + 5, x = 6 + (i % 7) * (cw - 12) / 7, y = ch * 0.3 + Math.floor(i / 7) * ch * 0.13;
      g.fillText(String(d), x, y);
      if (d < 14) { g.strokeStyle = '#222'; g.beginPath(); g.moveTo(x - 2, y - 7); g.lineTo(x + 9, y + 2); g.stroke(); }
    }
  }, 0.36, 0.48, 128);
  cal.position.copy(W(-3.6, 1.6, -7.88));
  root.add(cal);
  const officeLight = light(new THREE.PointLight(0xffd8a0, 0, 6, 1.8), -3.6, H - 0.4, -4.8) as THREE.PointLight;
  // bilhete do Elias em cima da mesa
  const nota = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.2), new THREE.MeshStandardMaterial({ color: 0xd8ceb0 }));
  nota.rotation.x = -Math.PI / 2;
  place(nota, -3.3, 0.76, -6.5, 0.3);
  props.notaElias = nota;

  // DEPÓSITO (x -1.2..1.2, z -8..-1.6)
  prop('estanteMetal', -0.85, 0, -4.8, 0, [0.6, 1, 0.8]);
  solidBox(-1.1, -6.4, -0.6, -3.2);
  prop('caixa', 0.7, 0, -6.6, 0.3, [0.7, 0.7, 0.7]);
  prop('caixa', 0.75, 0.56, -6.55, -0.2, [0.6, 0.5, 0.6]);
  solidBox(0.4, -7.0, 1.1, -6.2, 1.0);

  // SALA DE CÓPIAS (x 1.2..6, z -8..-1.6): a cadeia de videocassetes gravando sem parar
  prop('estanteMetal', 5.6, 0, -4.8, 0, [0.8, 1, 0.75]);
  solidBox(5.35, -6.3, 5.85, -3.3);
  const vcrLeds: THREE.Mesh[] = [];
  const ledMat = new THREE.MeshBasicMaterial({ color: 0xff2020 });
  for (let lv = 0; lv < 3; lv++) for (let k = 0; k < 3; k++) {
    const y = 0.22 + lv * 0.5, z = -6.0 + k * 0.95;
    prop('vcr', 5.6, y, z, -Math.PI / 2);
    const led = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.012, 0.012), ledMat);
    place(led, 5.43, y + 0.06, z + 0.1);
    vcrLeds.push(led);
  }
  // mesa da matriz
  box(1.4, 0.75, 0.7, 3.0, 0.375, -6.9, M.darkWood);
  const matriz = prop('vcr', 3.0, 0.75, -6.85, 0);
  props.matriz = matriz;
  prop('tv', 3.0, 0.84, -7.25, 0, [0.85, 0.9, 0.9]);
  const matrizScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.38), new THREE.MeshBasicMaterial({ color: 0x050505, map: tvStatic.texture }));
  place(matrizScreen, 3.0, 1.1, -7.0);
  tvScreens.push(matrizScreen);
  const matrizLabel = pic((g, cw, ch) => {
    g.fillStyle = '#e8e2d0'; g.fillRect(0, 0, cw, ch);
    g.fillStyle = '#a01010'; g.font = `bold ${ch * 0.6}px monospace`; g.textAlign = 'center';
    g.fillText('MATRIZ', cw / 2, ch * 0.72);
  }, 0.12, 0.03, 64);
  matrizLabel.rotation.x = -Math.PI / 2;
  place(matrizLabel, 3.0, 0.845, -6.75);
  props.matrizLabel = matrizLabel;
  // cabos pendurados entre os aparelhos
  const cableMat = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.9 });
  for (let i = 0; i < 6; i++) {
    const pts = [W(5.4, 0.3 + i * 0.25, -6 + i * 0.3), W(4.4, 0.1, -5 + i * 0.2), W(3.4, 0.76, -6.7)];
    const curve = new THREE.CatmullRomCurve3(pts);
    root.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 10, 0.008, 4), cableMat));
  }
  const copyLight = light(new THREE.PointLight(0xff3030, 0, 5, 2), 4.5, 1.2, -5.5) as THREE.PointLight;

  // --- BECO (z -13..-8) e passagem lateral (x 6.2..8.2) ------------------------------
  plane(24, 6, 1, 0.005, -11, M.wetAsphalt);
  plane(2, 16.2, 7.2, 0.005, 0, M.concrete);
  box(T, 3, 16, 8.2, 1.5, 0, M.plaster);                                          // parede do bar (lado da passagem)
  box(24, 4, T, 1, 2, -13.5, M.plaster);                                          // muro do fundo do beco
  box(T, 4, 5.5, -11, 2, -10.75, M.plaster);
  box(T, 4, 5.5, 13, 2, -10.75, M.plaster);
  box(4.8, 4, T, -8.6, 2, -8, M.plaster);                                         // fundo da farmácia
  box(4.8, 4, T, 10.6, 2, -8, M.plaster);                                         // fundo do bar
  prop('cacamba', -4.0, 0, -11.9, 0);
  solidBox(-5.0, -12.5, -3.0, -11.3, 1.3);
  const sacoMat = new THREE.MeshStandardMaterial({ color: 0x0c0c0e, roughness: 0.35 });
  for (const [x, z, r] of [[-2.4, -12.2, 0.35], [-2.0, -12.8, 0.3], [5.5, -12.6, 0.4]]) {
    const sac = new THREE.Mesh(new THREE.SphereGeometry(r, 8, 6), sacoMat);
    sac.scale.y = 0.75;
    place(sac, x, r * 0.7, z);
  }
  // portão entreaberto da passagem
  const gate = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.8, 1.0), M.metal);
  place(gate, 6.4, 0.9, 7.4, 0.9);
  const becoLight = light(new THREE.PointLight(0xffe8c0, 6, 7, 1.8), 0.9, 2.7, -8.6) as THREE.PointLight; // lampadinha da porta dos fundos
  const becoBulb = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 4), new THREE.MeshBasicMaterial({ color: 0xfff0c0 }));
  place(becoBulb, 0.9, 2.75, -8.15);
  // câmera de segurança do beco (caixinha em cima da porta)
  const camBox = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 0.26), M.darkPlastic);
  place(camBox, 0, 2.85, -8.25);

  // --- câmeras da loja (entram no celular com a energia) ---------------------------
  const storeCams: CamSpot[] = [
    { name: 'SALÃO', position: W(-5.6, 2.8, 7.6), target: W(2, 0.6, 1.5) },
    { name: 'BALCÃO', position: W(5.6, 2.8, 7.5), target: W(-1, 0.6, 1.0) },
    { name: 'FUNDOS', position: W(5.6, 2.6, -0.3), target: W(-6, 0.8, -1.0) },
    { name: 'CÓPIAS', position: W(5.7, 2.7, -2.0), target: W(2.5, 0.5, -7.0) },
    { name: 'BECO', position: W(0, 2.85, -8.45), target: W(0, 0.6, -12.5) },
  ];
  for (const c of storeCams) {
    const g = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.1, 0.22), M.darkPlastic);
    g.position.copy(c.position);
    g.lookAt(c.target);
    root.add(g);
  }

  // --- chuva (só fora da loja) -------------------------------------------------------
  const RAIN = matchMedia('(pointer: coarse)').matches ? 900 : 1800; // celular: metade da chuva
  const rainGeo = new THREE.BufferGeometry();
  const rainPos = new Float32Array(RAIN * 6);
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
  const rain = new THREE.LineSegments(rainGeo, new THREE.LineBasicMaterial({ color: 0x8a96a8, transparent: true, opacity: 0.35 }));
  rain.frustumCulled = false;
  root.add(rain);
  const drops = new Float32Array(RAIN * 3);
  const respawnDrop = (i: number, px: number, pz: number, anyY: boolean) => {
    for (let k = 0; k < 6; k++) {
      const x = px + (Math.random() - 0.5) * 24, z = pz + (Math.random() - 0.5) * 24;
      const lx = x - O.x, lz = z - O.z;
      if (lx > -6.2 && lx < 6.2 && lz > -8.2 && lz < 8.2) continue; // telhado da loja
      drops[i * 3] = x; drops[i * 3 + 2] = z;
      drops[i * 3 + 1] = anyY ? Math.random() * 9 : 9;
      return;
    }
    drops[i * 3 + 1] = -10;
  };
  let rainInit = false;

  // --- textura de chiado das TVs -----------------------------------------------------
  function staticTexture() {
    const c = document.createElement('canvas');
    c.width = 64; c.height = 48;
    const t = new THREE.CanvasTexture(c);
    t.magFilter = THREE.NearestFilter;
    return { canvas: c, texture: t };
  }
  const barsTex = (() => {
    const c = document.createElement('canvas');
    c.width = 64; c.height = 48;
    const g = c.getContext('2d')!;
    ['#c0c0c0', '#c0c000', '#00c0c0', '#00c000', '#c000c0', '#c00000', '#0000c0'].forEach((col, i) => { g.fillStyle = col; g.fillRect(i * 64 / 7, 0, 64 / 7 + 1, 34); });
    g.fillStyle = '#101010'; g.fillRect(0, 34, 64, 14);
    const t = new THREE.CanvasTexture(c);
    t.magFilter = THREE.NearestFilter;
    return t;
  })();
  let tvMode: 'off' | 'static' | 'feed' | 'bars' = 'off';

  // --- navegação do Inquilino (loja + beco + passagem + calçada) ----------------------
  const nav = new NavGrid(O.x - 12, O.z - 14, O.x + 14, O.z + 13);
  const rebuildNav = () => nav.rebuild(myColliders);

  let power = false;
  let memory = false;
  const applyLights = () => {
    const on = power || memory;
    for (const l of salaoLights) l.intensity = on ? 14 : 0;
    for (const t of tubes) (t.material as THREE.MeshBasicMaterial).color.setHex(on ? 0xeaf2ff : 0x1a1a1a);
    corrLight.intensity = on ? 4 : 0;
    officeLight.intensity = on ? 5 : 0;
    copyLight.intensity = on || tvMode !== 'off' ? 2.5 : 0;
    neonMat.color.setHex(on ? 0xff3a7a : 0x301018);
    neonLight.intensity = on ? 6 : 0;
    tvGlow.intensity = tvMode === 'off' ? 0 : 2;
    keyLed.material.color.setHex(power ? 0xff2020 : 0x300000);
  };

  const spots: Record<string, THREE.Vector3> = {
    carro: W(-4.5, 0, 16.2),
    calcada: W(-2.5, 0.12, 10.8),
    passagem: W(7.2, 0, 6),
    becoEntrada: W(7.2, 0, -9.5),
    cacamba: W(-4, 0, -10.8),
    portaFundos: W(0, 1.1, -8.3),
    cadeado: W(0.38, 1.05, -8.14),
    deposito: W(0, 0, -4.5),
    quadro: W(-1.45, 1.5, -2.4),
    notaElias: W(-3.3, 0.8, -6.5),
    mesaElias: W(-3.6, 0, -5.5),
    livro: W(3.0, 1.1, 1.5),
    balcaoCliente: W(3.0, 0, 2.6),
    balcaoDentro: W(3.4, 0, 0.95),
    fitaInquilino: W(-5.2, 0.5, 2.1),
    terror: W(-4.6, 0, 2.6),
    teclado: W(4.25, 1.3, back + 0.1),
    copias: W(3.5, 0, -4.0),
    matriz: W(3.0, 0.85, -6.85),
    matrizFrente: W(3.0, 0, -5.9),
    manivela: W(1.85, 1.2, 7.85),
    portaAcoDentro: W(0, 0, 6.8),
    portaAcoFora: W(0, 0.12, 9.6),
    corredor: W(0, 0, -0.8),
    salaoCentro: W(-1.2, 0, 4.5),
  };

  const loc: Locadora = {
    spots, storeCams, nav, rebuildNav, backDoor, copyDoor, padlock, props,
    breakPadlock() {
      padlock.visible = false;
      const i = shootables.indexOf(padlock);
      if (i >= 0) shootables.splice(i, 1);
    },
    shutter,
    setActive(on) {
      root.visible = on;
      for (const l of lights) l.visible = on;
      if (on) { rebuildNav(); applyLights(); }
    },
    setPower(on) { power = on; applyLights(); },
    setMemory(on) { memory = on; applyLights(); },
    setTvs(mode, feed) {
      tvMode = mode;
      for (const s of tvScreens) {
        const m = s.material as THREE.MeshBasicMaterial;
        m.map = mode === 'feed' && feed ? feed : mode === 'bars' ? barsTex : tvStatic.texture;
        m.color.setHex(mode === 'off' ? 0x050505 : mode === 'feed' ? 0xa8c8a8 : 0xffffff);
        m.needsUpdate = true;
      }
      applyLights();
    },
    hideProp(id) { if (props[id]) props[id].visible = false; },
    inside(p) {
      const lx = p.x - O.x, lz = p.z - O.z;
      return lx > -6 && lx < 6 && lz > -8 && lz < 8;
    },
    room(p) {
      const lx = p.x - O.x, lz = p.z - O.z;
      if (lz >= 8) return 'rua';
      if (lz < -8) return 'beco';
      if (lx > 6) return 'passagem';
      if (lz >= 0) return 'salao';
      if (lz > -1.6) return 'corredor';
      if (lx < -1.2) return 'escritorio';
      if (lx < 1.2) return 'deposito';
      return 'copias';
    },
    update(dt, time, player) {
      if (!root.visible) return;
      backDoor.update(dt);
      copyDoor.update(dt);
      // TVs chiando
      if (tvMode === 'static' || tvMode === 'off') {
        const g = tvStatic.canvas.getContext('2d')!;
        const img = g.createImageData(64, 48);
        for (let i = 0; i < img.data.length; i += 4) {
          const v = Math.random() * (tvMode === 'off' ? 0 : 200);
          img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
          img.data[i + 3] = 255;
        }
        g.putImageData(img, 0, 0);
        tvStatic.texture.needsUpdate = true;
      }
      // LEDs de gravação piscando na sala de cópias
      const blink = Math.floor(time * 2) % 2 === 0 && (power || memory || tvMode !== 'off');
      ledMat.color.setHex(blink ? 0xff2020 : 0x300505);
      // fluorescente falhando
      if (power && Math.random() < 0.02) salaoLights[0].intensity = Math.random() < 0.5 ? 2 : 14;
      // chuva
      if (!rainInit) {
        for (let i = 0; i < RAIN; i++) respawnDrop(i, player.x, player.z, true);
        rainInit = true;
      }
      const fall = dt * 13;
      for (let i = 0; i < RAIN; i++) {
        drops[i * 3 + 1] -= fall;
        if (drops[i * 3 + 1] < 0) respawnDrop(i, player.x, player.z, false);
        const x = drops[i * 3], y = drops[i * 3 + 1], z = drops[i * 3 + 2];
        rainPos.set([x, y, z, x + 0.02, y + 0.35, z], i * 6);
      }
      rainGeo.attributes.position.needsUpdate = true;
      becoLight.intensity = 6 * (Math.random() < 0.01 ? 0.2 : 1);
    },
  };
  onHandFonts(() => { (shutterMesh.material as THREE.MeshStandardMaterial).map!.needsUpdate = true; });
  return loc;
}
