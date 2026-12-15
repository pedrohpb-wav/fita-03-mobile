import * as THREE from 'three';
import { createMaterials, createExteriorMaterials, applyWorldUV } from './Textures';
import { drawScrawl, WALL_FONT, onHandFonts } from './Scrawl';

/**
 * Tudo que fica fora da casa:
 *  - a estrada (BR de terra e asfalto remendado, no eixo x, em z = 40)
 *  - a entrada de terra até a varanda, a caixa de correio "O. RAMOS", cerca e árvores
 *  - o POSTO SANTA RITA (x ≈ 120): cobertura com duas bombas, conveniência com o
 *    seu Jair no balcão, banheiro nos fundos, orelhão e a câmera de segurança do posto
 *  - o carro do Davi (move nas cutscenes)
 *
 * A neblina e as luzes mudam por "zona" (posto / casa), pra não pesar: só as
 * luzes da zona em que o jogador está ficam ligadas.
 */

export type Zone = 'posto' | 'casa' | 'estrada' | 'nenhum';

export interface Exterior {
  car: THREE.Group;
  /** filho do carro onde o Davi senta (pra cutscene de dirigir) */
  driverSeat: THREE.Object3D;
  setHeadlights(on: boolean): void;
  postoCam: THREE.PerspectiveCamera;
  spots: Record<string, THREE.Vector3>;
  bathDoor: { open(): void; close(): void; readonly isOpen: boolean };
  bathLight: THREE.PointLight;
  storeLight: THREE.PointLight;
  canopyLights: THREE.PointLight[];
  /** monitorzinho do balcão: textura mostrando a câmera do posto */
  setMonitor(state: 'normal' | 'vulto' | 'chiado'): void;
  setZone(zone: Zone): void;
  update(dt: number, time: number): void;
}

interface PropData {
  groups: { mat: string; positions: number[]; normals: number[]; uvs: number[] }[];
}

export const POSTO = new THREE.Vector3(120, 0, 52);
export const ROAD_Z = 40;

export function buildExterior(scene: THREE.Scene, colliders: THREE.Box3[]): Exterior {
  const M = { ...createMaterials(), ...createExteriorMaterials() } as unknown as Record<string, THREE.Material>;
  const add = (o: THREE.Object3D) => { scene.add(o); return o; };
  const col = (x1: number, z1: number, x2: number, z2: number, h = 2.5) =>
    colliders.push(new THREE.Box3(new THREE.Vector3(Math.min(x1, x2), 0, Math.min(z1, z2)), new THREE.Vector3(Math.max(x1, x2), h, Math.max(z1, z2))));

  // --- móveis/objetos esculpidos (mesmo formato dos móveis da casa) -----------
  const cache = new Map<string, Promise<PropData>>();
  const prop = (name: string, x: number, y: number, z: number, rotY = 0, scale: [number, number, number] = [1, 1, 1], parent: THREE.Object3D = scene) => {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.y = rotY;
    g.scale.set(...scale);
    parent.add(g);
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
        for (let i = 0; i < uv.length; i += 2) { uv[i] = grp.uvs[i] / tile[0] + x * 0.1; uv[i + 1] = grp.uvs[i + 1] / tile[1]; }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(grp.positions, 3));
        geo.setAttribute('normal', new THREE.Float32BufferAttribute(grp.normals, 3));
        geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
        g.add(new THREE.Mesh(geo, mat));
      }
    }).catch(() => {
      g.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), M.metal)); // não carregou: caixinha
    });
    return g;
  };

  const plane = (w: number, d: number, x: number, y: number, z: number, mat: THREE.Material, rotY = 0) => {
    const geo = new THREE.PlaneGeometry(w, d);
    const tile = (mat.userData as { tile?: [number, number] | null }).tile;
    if (tile) {
      const uv = geo.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * w + x) / tile[0], (uv.getY(i) * d + z) / tile[1]);
    }
    const p = new THREE.Mesh(geo, mat);
    p.rotation.set(-Math.PI / 2, 0, rotY);
    p.position.set(x, y, z);
    return add(p);
  };
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material, solid = true) => {
    const geo = new THREE.BoxGeometry(w, h, d);
    const tile = (mat.userData as { tile?: [number, number] | null }).tile;
    if (tile) applyWorldUV(geo, new THREE.Vector3(x, y, z), tile);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    add(m);
    if (solid) { m.updateMatrixWorld(); colliders.push(new THREE.Box3().setFromObject(m)); }
    return m;
  };
  const sign = (draw: (g: CanvasRenderingContext2D, w: number, h: number) => void, w: number, h: number, pxW = 256) => {
    const c = document.createElement('canvas');
    c.width = pxW;
    c.height = Math.round((pxW * h) / w);
    const g = c.getContext('2d')!;
    draw(g, c.width, c.height);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.magFilter = THREE.NearestFilter;
    return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: t, toneMapped: false }));
  };

  // --- chão, estrada, entrada -------------------------------------------------
  plane(420, 220, 60, -0.02, 30, M.grass);
  plane(260, 7, 70, 0.0, ROAD_Z, M.asphalt);
  for (let x = -58; x < 198; x += 6) plane(2.6, 0.14, x, 0.006, ROAD_Z, M.lineYellow);  // faixa tracejada
  plane(3.2, 26, 0, 0.003, 23.6, M.dirt);                                              // entrada de terra até a varanda
  plane(5, 4, 1.6, 0.004, 14.2, M.dirt);                                               // onde o carro para

  // cerca de arame com moirões tortos na frente do terreno
  const r = mulberry(77);
  for (let x = -26; x <= 26; x += 2.2) {
    if (Math.abs(x) < 2.2) continue;
    const post = box(0.12, 1.2 + r() * 0.2, 0.12, x, 0.6, 36.6, M.darkWood, false);
    post.rotation.z = (r() - 0.5) * 0.15;
  }
  for (const y of [0.55, 0.95]) for (const s of [-1, 1]) {
    const wire = new THREE.Mesh(new THREE.BoxGeometry(24, 0.012, 0.012), M.metal);
    wire.position.set(s * 14, y, 36.6);
    add(wire);
  }
  // caixa de correio
  box(0.08, 1.1, 0.08, 2.4, 0.55, 36.2, M.darkWood, false);
  box(0.45, 0.25, 0.3, 2.4, 1.2, 36.2, M.metal, false);
  const mail = sign((g, w, h) => {
    g.fillStyle = '#4a4e52';
    g.fillRect(0, 0, w, h);
    drawScrawl(g, 'O. RAMOS', 10, 4, { font: WALL_FONT, size: h * 0.55, color: '#e8e2d0', panic: 0.15, passes: 1 });
  }, 0.4, 0.16, 128);
  mail.position.set(2.4, 1.2, 36.36);
  add(mail);

  // árvores: beira da estrada e em volta do terreno (nunca na estrada, posto ou casa)
  const tr = mulberry(9);
  let n = 0;
  while (n < 90) {
    const x = -50 + tr() * 210;
    const z = -25 + tr() * 105;
    if (Math.abs(z - ROAD_Z) < 6) continue;
    if (x > 100 && x < 140 && z > 36 && z < 68) continue;     // posto
    if (Math.abs(x) < 15 && z < 33 && z > -18) continue;      // casa
    if (Math.abs(x) < 4 && z < 38) continue;                  // entrada
    const s = 0.8 + tr() * 0.7;
    prop(tr() < 0.35 ? 'arvoreSeca' : 'arvore', x, -0.05, z, tr() * 6.28, [s, s * (0.9 + tr() * 0.3), s]);
    n++;
  }

  // --- POSTO SANTA RITA ------------------------------------------------------
  const P = POSTO;
  plane(28, 15, P.x, 0.004, P.z - 1.5, M.concrete);
  // cobertura
  const canopy = box(13, 0.5, 7.5, P.x, 4.8, P.z - 4, M.enamel, false);
  canopy.material = new THREE.MeshStandardMaterial({ color: 0xd8d4c8, roughness: 0.7 });
  const faixa = box(13.05, 0.22, 7.55, P.x, 4.62, P.z - 4, M.paintRed, false);
  faixa.name = 'faixa';
  for (const x of [-4, 4]) box(0.35, 4.6, 0.35, P.x + x, 2.3, P.z - 4, M.enamel);
  // lâmpadas fluorescentes da cobertura
  const tube = new THREE.MeshBasicMaterial({ color: 0xeaf2ff });
  for (const x of [-3.5, 0, 3.5]) for (const z of [-1.8, 1.8]) {
    const t = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.04, 0.12), tube);
    t.position.set(P.x + x, 4.53, P.z - 4 + z);
    add(t);
  }
  const canopyLights = [-3, 3].map((x) => {
    const l = new THREE.PointLight(0xdfe8ff, 26, 16, 1.6);
    l.position.set(P.x + x, 4.2, P.z - 4);
    return add(l) as THREE.PointLight;
  });
  // bombas
  prop('bomba', P.x - 3, 0, P.z - 4, Math.PI / 2);
  prop('bomba', P.x + 3, 0, P.z - 4, Math.PI / 2);
  col(P.x - 3.45, P.z - 4.7, P.x - 2.55, P.z - 3.3);
  col(P.x + 2.55, P.z - 4.7, P.x + 3.45, P.z - 3.3);

  // totem com o nome e os preços
  box(0.3, 7, 0.3, P.x - 12, 3.5, P.z - 9, M.metal);
  const totem = sign((g, w, h) => {
    g.fillStyle = '#ece6d6';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#a01c14';
    g.fillRect(0, 0, w, h * 0.42);
    g.fillStyle = '#fff6e0';
    g.font = `bold ${h * 0.14}px Arial, sans-serif`;
    g.textAlign = 'center';
    g.fillText('POSTO', w / 2, h * 0.17);
    g.fillText('SANTA RITA', w / 2, h * 0.34);
    g.fillStyle = '#1a1a1a';
    g.font = `bold ${h * 0.1}px monospace`;
    g.textAlign = 'left';
    g.fillText('GASOLINA', w * 0.06, h * 0.58);
    g.fillText('ETANOL', w * 0.06, h * 0.76);
    g.fillText('DIESEL', w * 0.06, h * 0.94);
    g.fillStyle = '#c81e14';
    g.textAlign = 'right';
    g.fillText('7,49', w * 0.94, h * 0.58);
    g.fillText('4,89', w * 0.94, h * 0.76);
    g.fillText('6,3_', w * 0.94, h * 0.94); // falta um número
  }, 2.2, 3, 192);
  totem.position.set(P.x - 12, 5.2, P.z - 8.83);
  add(totem);
  const totemLight = new THREE.PointLight(0xffe8d0, 3, 6, 2);
  totemLight.position.set(P.x - 12, 5, P.z - 7.6);
  add(totemLight);

  // orelhão
  prop('orelhao', P.x - 10, 0, P.z - 2, Math.PI * 0.85);
  col(P.x - 10.3, P.z - 2.3, P.x - 9.7, P.z - 1.7);

  // conveniência (x -6..6, z +2..+8 em relação ao posto); porta no meio da frente
  const SX0 = P.x - 6, SX1 = P.x + 6, SZ0 = P.z + 2, SZ1 = P.z + 8;
  const H = 3.2;
  plane(12, 6, P.x, 0.01, P.z + 5, M.kitchenTile);
  const ceil = plane(12, 6, P.x, H, P.z + 5, M.ceiling);
  ceil.rotation.x = Math.PI / 2;
  box(12.2, 0.6, 6.2, P.x, H + 0.3, P.z + 5, M.plaster, false);                   // laje
  box(12.4, 0.7, 0.12, P.x, H + 0.25, SZ0 - 0.08, M.paintRed, false);             // faixa da fachada
  const facade = sign((g, w, h) => {
    g.fillStyle = '#a01c14';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#fff1d8';
    g.font = `bold ${h * 0.62}px Arial, sans-serif`;
    g.textAlign = 'center';
    g.fillText('CONVENIÊNCIA 24H', w / 2, h * 0.74);
  }, 5, 0.55, 256);
  facade.position.set(P.x, H + 0.25, SZ0 - 0.15);
  facade.rotation.y = Math.PI;
  add(facade);
  box(0.2, H, 6, SX0, H / 2, P.z + 5, M.plaster);                                  // lateral esquerda
  box(0.2, H, 6, SX1, H / 2, P.z + 5, M.plaster);                                  // lateral direita
  box(12, H, 0.2, P.x, H / 2, SZ1, M.plaster);                                     // fundo
  // frente: mureta + vidro, com a porta no meio (x -0.7..0.7)
  for (const s of [-1, 1]) {
    box(5.3, 0.9, 0.2, P.x + s * 3.35, 0.45, SZ0, M.plaster);
    const glass = new THREE.Mesh(new THREE.BoxGeometry(5.3, H - 0.9, 0.04), new THREE.MeshStandardMaterial({ color: 0x223038, transparent: true, opacity: 0.28, roughness: 0.05, metalness: 0.6 }));
    glass.position.set(P.x + s * 3.35, 0.9 + (H - 0.9) / 2, SZ0);
    add(glass);
    col(P.x + s * 0.7, SZ0 - 0.1, P.x + s * 6, SZ0 + 0.1, 3);
  }
  box(1.4, 0.5, 0.2, P.x, H - 0.25, SZ0, M.plaster, false);                       // verga da porta
  // dentro
  prop('balcao', P.x - 2.5, 0, P.z + 6.5, Math.PI);
  col(P.x - 3.75, P.z + 6.15, P.x - 1.25, P.z + 6.85);
  for (const [x, z] of [[2.2, 4.3], [2.2, 6.2]] as [number, number][]) {
    prop('estanteMetal', P.x + x, 0, P.z + z, Math.PI / 2, [1, 0.8, 0.6]);
    col(P.x + x - 1.25, P.z + z - 0.3, P.x + x + 1.25, P.z + z + 0.3);
  }
  for (let i = 0; i < 3; i++) prop('geladeira', P.x + 5.5, 0, P.z + 3.2 + i * 0.75, Math.PI / 2, [1.05, 1.15, 1.05]); // freezers de bebida
  col(P.x + 5.1, P.z + 2.8, P.x + 6, P.z + 5.4);
  // produtos coloridos nas prateleiras (caixinhas)
  const pr2 = mulberry(31);
  const prodMats = [0xb83a2a, 0x2a5ab8, 0xe0c040, 0x3a8a3a, 0xd8d8d0].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.6 }));
  for (const z of [4.3, 6.2]) for (const y of [0.18, 0.62, 1.02, 1.42]) for (let i = 0; i < 9; i++) {
    if (pr2() < 0.25) continue;
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.12 + pr2() * 0.1, 0.12 + pr2() * 0.14, 0.14), prodMats[Math.floor(pr2() * 5)]);
    m.position.set(P.x + 1.1 + i * 0.26, y + 0.12, P.z + z + (pr2() - 0.5) * 0.15);
    add(m);
  }
  const storeLight = new THREE.PointLight(0xe6f0ff, 14, 12, 1.6);
  storeLight.position.set(P.x, H - 0.3, P.z + 5);
  add(storeLight);
  for (const x of [-3, 0, 3]) {
    const t = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.04, 0.12), tube);
    t.position.set(P.x + x, H - 0.03, P.z + 5);
    add(t);
  }
  // monitor das câmeras em cima do balcão: textura que a história troca
  const monC = document.createElement('canvas');
  monC.width = 96; monC.height = 72;
  const monTex = new THREE.CanvasTexture(monC);
  monTex.magFilter = THREE.NearestFilter;
  const monitor = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.23), new THREE.MeshBasicMaterial({ map: monTex, toneMapped: false }));
  monitor.position.set(P.x - 3.2, 1.23, P.z + 6.46);
  monitor.rotation.y = Math.PI;
  add(monitor);
  let monState: 'normal' | 'vulto' | 'chiado' = 'normal';
  const drawMonitor = (t: number) => {
    const g = monC.getContext('2d')!;
    const img = g.createImageData(96, 72);
    for (let i = 0; i < img.data.length; i += 4) {
      const px = (i / 4) % 96, py = Math.floor(i / 4 / 96);
      let l = 0;
      if (monState === 'chiado') l = Math.random() * 200;
      else {
        // cobertura vista de cima: piso claro, bombas escuras, carro, borda escura da estrada
        l = py > 52 ? 30 : 110 + Math.sin(px * 0.3) * 4;
        if (py > 26 && py < 40 && ((px > 22 && px < 30) || (px > 62 && px < 70))) l = 50;
        if (py > 34 && py < 48 && px > 30 && px < 56) l = 70;
        if (monState === 'vulto' && px > 82 && px < 87 && py > 34 && py < 64) l = 8;   // alguém na beira da luz
        l += (Math.random() - 0.5) * 30;
      }
      const sc = py % 2 ? 0.8 : 1;
      img.data[i] = l * 0.8 * sc; img.data[i + 1] = l * sc; img.data[i + 2] = l * 0.85 * sc; img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    g.fillStyle = '#d0ffd0';
    g.font = '8px monospace';
    g.fillText('CAM2 BOMBAS', 3, 9);
    g.fillText(new Date(Date.UTC(2026, 9, 31, 2, 14, Math.floor(t) % 60)).toISOString().slice(11, 19), 52, 68);
    monTex.needsUpdate = true;
  };

  // banheiro dos fundos: entrada pela lateral direita, do lado de fora
  const BX = P.x + 8.6, BZ = P.z + 6;
  box(3, H, 0.15, BX, H / 2, BZ - 1.6, M.plaster);
  box(3, H, 0.15, BX, H / 2, BZ + 1.6, M.plaster);
  box(0.15, H, 3.2, BX + 1.5, H / 2, BZ, M.plaster);
  box(0.15, H, 1.1, BX - 1.5, H / 2, BZ - 1.05, M.plaster);                        // parede da porta
  box(0.15, H, 1.1, BX - 1.5, H / 2, BZ + 1.05, M.plaster);
  box(0.15, 0.9, 1.0, BX - 1.5, H - 0.45, BZ, M.plaster, false);
  box(3.2, 0.2, 3.4, BX, H + 0.1, BZ, M.plaster, false);
  plane(3, 3.2, BX, 0.012, BZ, M.bathTile);
  prop('pia', BX + 1.2, 0, BZ - 0.6, -Math.PI / 2);
  prop('vaso', BX + 0.9, 0, BZ + 1.15, Math.PI);
  col(BX + 0.9, BZ - 0.9, BX + 1.45, BZ - 0.3);
  col(BX + 0.6, BZ + 0.8, BX + 1.2, BZ + 1.55);
  const mirror = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.6), new THREE.MeshStandardMaterial({ color: 0x1c2428, metalness: 1, roughness: 0.2 }));
  mirror.position.set(BX + 1.42, 1.5, BZ - 0.6);
  mirror.rotation.y = -Math.PI / 2;
  add(mirror);
  const bathLight = new THREE.PointLight(0xfff0d0, 5, 5, 1.8);
  bathLight.position.set(BX, H - 0.3, BZ);
  add(bathLight);
  // escrito no espelho, só aparece depois
  const mirrorWrite = sign((g, w, h) => {
    g.clearRect(0, 0, w, h);
    onHandFonts(() => {
      g.clearRect(0, 0, w, h);
      drawScrawl(g, 'VOLTA', 8, h * 0.25, { font: WALL_FONT, size: h * 0.3, color: '#5a0a08', panic: 0.7, drips: true, passes: 1 });
    });
  }, 0.46, 0.3, 128);
  (mirrorWrite.material as THREE.MeshBasicMaterial).transparent = true;
  mirrorWrite.position.set(BX + 1.41, 1.55, BZ - 0.6);
  mirrorWrite.rotation.y = -Math.PI / 2;
  mirrorWrite.visible = false;
  mirrorWrite.name = 'mirrorWrite';
  add(mirrorWrite);
  // porta do banheiro (abre pra fora)
  const doorPivot = new THREE.Group();
  doorPivot.position.set(BX - 1.5, 0, BZ - 0.5);
  const doorMesh = new THREE.Mesh(new THREE.BoxGeometry(0.05, 2.25, 1.0), M.door ?? M.darkWood);
  doorMesh.position.set(0, 1.125, 0.5);
  doorPivot.add(doorMesh);
  add(doorPivot);
  const doorCol = new THREE.Box3(new THREE.Vector3(BX - 1.55, 0, BZ - 0.5), new THREE.Vector3(BX - 1.45, 2.3, BZ + 0.5));
  colliders.push(doorCol);
  let doorT = 0, doorTarget = 0;
  const bathDoor = {
    open() { doorTarget = 1; doorCol.makeEmpty(); },  // girando: sem colisão
    close() { doorTarget = 0; doorCol.set(new THREE.Vector3(BX - 1.55, 0, BZ - 0.5), new THREE.Vector3(BX - 1.45, 2.3, BZ + 0.5)); },
    get isOpen() { return doorTarget === 1; },
  };

  // limites do posto (não dá pra sair andando pela estrada no escuro)
  col(P.x - 15, P.z - 12.2, P.x + 15, P.z - 12);   // beira da estrada
  col(P.x - 15.2, P.z - 12, P.x - 15, P.z + 12);
  col(P.x + 15, P.z - 12, P.x + 15.2, P.z + 12);
  col(P.x - 15, P.z + 11.8, P.x + 15, P.z + 12);

  // câmera de segurança do posto (canto da cobertura, olhando as bombas)
  const postoCam = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 60);
  postoCam.position.set(P.x + 6.2, 4.3, P.z - 0.9);
  postoCam.lookAt(P.x - 2, 0.5, P.z - 6.5);
  const camBox = box(0.18, 0.14, 0.3, P.x + 6.2, 4.4, P.z - 0.9, M.darkPlastic, false);
  camBox.lookAt(P.x - 2, 0.5, P.z - 6.5);

  // --- carro do Davi ----------------------------------------------------------
  const car = new THREE.Group();
  prop('carro', 0, 0, 0, 0, [1, 1, 1], car);
  const dash = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.16, 0.3), M.darkPlastic);
  dash.position.set(0, 0.92, 0.62);
  const gauge = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.09), new THREE.MeshBasicMaterial({ color: 0x5fd0a0 }));
  gauge.position.set(0.36, 0.95, 0.465);
  gauge.rotation.y = Math.PI;
  gauge.rotation.x = 0.4;
  const dashLight = new THREE.PointLight(0x5fd0a0, 0.6, 1.4, 2);
  dashLight.position.set(0.36, 0.98, 0.4);
  const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.018, 6, 14), M.rubber);
  wheel.position.set(0.36, 1.0, 0.36);
  wheel.rotation.x = -0.5;
  car.add(dash, gauge, dashLight, wheel);
  const driverSeat = new THREE.Object3D();
  driverSeat.position.set(0.36, -0.05, -0.12);
  car.add(driverSeat);
  const heads = [-0.6, 0.6].map((x) => {
    const l = new THREE.SpotLight(0xfff0c8, 0, 40, 0.45, 0.5, 1.2);
    l.position.set(x, 0.68, 1.95);
    l.target.position.set(x * 2, 0, 14);
    car.add(l, l.target);
    return l;
  });
  const setHeadlights = (on: boolean) => {
    for (const l of heads) l.intensity = on ? 60 : 0;
    (M.farol as THREE.MeshStandardMaterial).emissive.setHex(on ? 0xfff0c0 : 0x000000);
    (M.lanterna as THREE.MeshStandardMaterial).emissive.setHex(on ? 0x900000 : 0x000000);
  };
  car.position.set(P.x - 3, 0, P.z - 6.2);
  car.rotation.y = Math.PI / 2;
  add(car);
  const carCol = new THREE.Box3();
  colliders.push(carCol);
  const syncCarCol = () => {
    car.updateMatrixWorld();
    carCol.setFromCenterAndSize(car.position.clone().setY(0.8), Math.abs(Math.sin(car.rotation.y)) > 0.7 ? new THREE.Vector3(3.9, 1.6, 1.7) : new THREE.Vector3(1.7, 1.6, 3.9));
  };
  syncCarCol();

  const spots: Record<string, THREE.Vector3> = {
    bomba: new THREE.Vector3(P.x - 3, 1.2, P.z - 4.9),
    tanque: new THREE.Vector3(P.x - 4.2, 0.8, P.z - 5.4),
    carroPorta: new THREE.Vector3(P.x - 2.4, 1.0, P.z - 5.3),
    jair: new THREE.Vector3(P.x - 2.5, 0, P.z + 7.25),
    balcao: new THREE.Vector3(P.x - 2.5, 1.1, P.z + 5.9),
    pilhas: new THREE.Vector3(P.x + 2.2, 1.1, P.z + 3.95),
    cafe: new THREE.Vector3(P.x - 5.4, 1.1, P.z + 7.3),
    banheiroPorta: new THREE.Vector3(BX - 1.6, 1.2, BZ),
    banheiroPia: new THREE.Vector3(BX + 1.1, 1.1, BZ - 0.6),
    orelhao: new THREE.Vector3(P.x - 10, 1.5, P.z - 2.1),
    spawnPosto: new THREE.Vector3(P.x - 2.2, 0, P.z - 3.6),
    saidaLoja: new THREE.Vector3(P.x, 0, P.z + 1),
    estradaBeira: new THREE.Vector3(P.x - 15, 0, P.z - 11),
  };
  // máquina de café no balcão lateral
  box(0.9, 1.0, 0.5, P.x - 5.4, 0.5, P.z + 7.6, M.wood);
  box(0.3, 0.42, 0.3, P.x - 5.4, 1.21, P.z + 7.6, M.darkPlastic, false);

  // --- zonas: luzes e neblina ---------------------------------------------------
  const postoLights: THREE.Light[] = [...canopyLights, storeLight, bathLight, totemLight];
  let houseLights: THREE.Light[] | null = null;
  const setZone = (zone: Zone) => {
    if (!houseLights) {
      houseLights = [];
      scene.traverse((o: THREE.Object3D) => {
        const l = o as THREE.Light;
        if (!l.isLight || (l as THREE.HemisphereLight).isHemisphereLight || postoLights.includes(l) || heads.includes(l as THREE.SpotLight) || l === dashLight) return;
        // lanterna do celular, clarão da arma: andam com o jogador, nunca entram na zona
        for (let a = l.parent; a; a = a.parent) if ((a as THREE.Camera).isCamera) return;
        const p = l.getWorldPosition(new THREE.Vector3());
        if (Math.abs(p.x) < 12 && p.z > -14 && p.z < 13) houseLights!.push(l);
      });
    }
    for (const l of postoLights) l.visible = zone === 'posto';
    for (const l of houseLights) l.visible = zone !== 'posto' && zone !== 'nenhum'; // 'nenhum': capítulo 2, longe daqui
    const fog = scene.fog as THREE.FogExp2 | null;
    if (fog && zone !== 'nenhum') fog.density = zone === 'casa' ? 0.09 : zone === 'posto' ? 0.05 : 0.04;
  };

  let monT = 0;
  return {
    car, driverSeat, setHeadlights, postoCam, spots, bathDoor, bathLight, storeLight, canopyLights,
    setMonitor(s) { monState = s; drawMonitor(0); },
    setZone,
    update(dt, time) {
      doorT += (doorTarget - doorT) * Math.min(1, dt * 4);
      // abre pra DENTRO do banheiro (não fecha o beco entre a loja e o banheiro)
      doorPivot.rotation.y = doorT * (Math.PI / 2);
      if (doorTarget === 1 && doorT > 0.995 && doorCol.isEmpty()) {
        doorPivot.updateMatrixWorld(true);
        doorCol.setFromObject(doorMesh).expandByVector(new THREE.Vector3(-0.01, 0, -0.01)); // aberta = parede fina
      }
      syncCarCol();
      monT -= dt;
      if (monT <= 0) { monT = 0.12; drawMonitor(time); }
      for (const t of [canopyLights[1]]) t.intensity = 26 * (Math.random() < 0.015 ? 0.2 : 1); // uma lâmpada falhando
    },
  };
}

function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
