import * as THREE from 'three';
import { LAYERS, setLayer } from './layers';
import { NavGrid } from './Nav';
import { CONFIG } from './config';
import { drawScrawl, onHandFonts, WALL_FONT } from './Scrawl';
import { revolverModel } from './Revolver';
import { createMaterials, applyWorldUV } from './Textures';
import { buildMannequin, buildEntity, animateEntity, loadBaked, bakedEntity, bakedMannequinGeometry, type MannequinVariant } from './Models';
import type { CamSpot } from './Phone';

const WALL_H = 2.8;
const WALL_T = 0.2;
const DOOR_H = 2.1;

// ============================================================================
//  PLANTA DA CASA (x pra direita/leste, z pra baixo/sul; o jogador começa no sul)
//
//  z=-12 +-----------+
//        |   PORÃO   |           z=-10 +--------------+
//        |           |-----+           |              |
//        |           | BAN |   (vazio) |    QUARTO    |
//        |           | HEI |           |   do tio     |
//        |           | RO  |           |              |
//  z=-2  +--[P]------+-[ ]-+-----------+--[ ]---------+
//        |                 CORREDOR                    |
//  z=0   +-----[ ]---+------[ ]------+------[E]-------+
//        |  COZINHA  |      SALA     |   ESCRITÓRIO   |
//       [F]          |               |                |
//  z=8   +-----------+------[C]------+----------------+
//                      |  VARANDA  |
//  z=11                +-----------+
//       x=-9        x=-4    0      x=4               x=9
//
//  [C] porta da frente   [E] escritório (trancada)   [P] porão (trancada)
//  [F] porta dos fundos (trancada, saída final)       [ ] vãos sem porta
// ============================================================================

export const ROOMS = {
  varanda: { x1: -3, x2: 3, z1: 8, z2: 11 },
  sala: { x1: -4, x2: 4, z1: 0, z2: 8 },
  cozinha: { x1: -9, x2: -4, z1: 0, z2: 8 },
  escritorio: { x1: 4, x2: 9, z1: 0, z2: 8 },
  corredor: { x1: -9, x2: 9, z1: -2, z2: 0 },
  porao: { x1: -9, x2: -3, z1: -12, z2: -2 },
  banheiro: { x1: -3, x2: 2, z1: -7, z2: -2 },
  quarto: { x1: 2, x2: 9, z1: -10, z2: -2 },
} as const;
export type RoomName = keyof typeof ROOMS | 'fora';

export function roomOf(p: THREE.Vector3): RoomName {
  for (const [name, r] of Object.entries(ROOMS)) {
    if (p.x >= r.x1 && p.x <= r.x2 && p.z >= r.z1 && p.z <= r.z2) return name as RoomName;
  }
  return 'fora';
}

interface Lamp {
  light: THREE.PointLight;
  bulb: THREE.MeshStandardMaterial;
  base: number;
  chance: number;
  offT: number;
  powerMul: number;
  powerChance: number;
  broken: boolean;
  cone?: THREE.MeshBasicMaterial;
}

export interface Mannequin {
  name: string;
  variant: MannequinVariant;
  holder: THREE.Group;
  pivot: THREE.Group;
  mat: THREE.MeshStandardMaterial;
  collider: THREE.Box3;
  health: number;
  flashT: number;
  fallT: number;
  hitCooldown: number;
}

/** Porta que gira na dobradiça. axis 'x' = parede horizontal no mapa, 'z' = vertical. */
export class Door {
  readonly pivot = new THREE.Group();
  readonly collider: THREE.Box3;
  isOpen = false;
  private closedBox: THREE.Box3;
  private t = 0;
  private target = 0;
  private base: number;
  private panel: THREE.Mesh;

  constructor(hx: number, hz: number, width: number, axis: 'x' | 'z', private openAngle: number, mat: THREE.Material, scene: THREE.Scene) {
    this.base = axis === 'x' ? 0 : -Math.PI / 2;
    this.pivot.position.set(hx, 0, hz);
    this.pivot.rotation.y = this.base;
    const panel = new THREE.Mesh(new THREE.BoxGeometry(width, DOOR_H, 0.06), mat);
    panel.position.set(width / 2, DOOR_H / 2, 0);
    const knobMat = new THREE.MeshStandardMaterial({ color: 0x8a7a50, metalness: 0.8, roughness: 0.3 });
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), knobMat);
    knob.position.set(width - 0.15, 1.0, 0.05);
    const knob2 = knob.clone();
    knob2.position.z = -0.05;
    this.pivot.add(panel, knob, knob2);
    this.panel = panel;
    scene.add(this.pivot);
    this.pivot.updateMatrixWorld(true);
    this.collider = new THREE.Box3().setFromObject(panel);
    this.closedBox = this.collider.clone();
  }

  /** Centro da porta fechada (pra interação). */
  center(): THREE.Vector3 {
    const c = this.closedBox.getCenter(new THREE.Vector3());
    c.y = 1.1;
    return c;
  }

  open(instant = false): void {
    if (this.isOpen) return;
    this.isOpen = true;
    this.target = 1;
    this.collider.makeEmpty(); // girando: sem colisão, pra nunca empurrar ninguém
    if (instant) this.t = 1;
    this.apply();
    if (instant) this.setOpenCollider();
  }

  /** Porta aberta continua sólida: a folha encostada vira parede fina. */
  private setOpenCollider(): void {
    this.pivot.updateMatrixWorld(true);
    this.collider.setFromObject(this.panel);
    this.collider.expandByVector(new THREE.Vector3(-0.01, 0, -0.01));
  }

  /** Bate a porta (rápido). */
  close(): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.target = 0;
    this.collider.copy(this.closedBox);
  }

  update(dt: number): void {
    if (this.t === this.target) return;
    this.t = this.target > this.t ? Math.min(1, this.t + dt * 0.8) : Math.max(0, this.t - dt * 4);
    this.apply();
    if (this.target === 1 && this.t === 1) this.setOpenCollider();
  }

  private apply(): void {
    const e = this.target === 1 ? 1 - Math.pow(1 - this.t, 3) : this.t;
    this.pivot.rotation.y = this.base + this.openAngle * e;
  }
}

export type DoorName = 'frente' | 'escritorio' | 'porao' | 'fundos';
export type LampName = 'varanda' | 'sala' | 'cozinha' | 'corredorA' | 'corredorB' | 'escritorio' | 'quarto' | 'banheiro' | 'porao';

export interface Level {
  colliders: THREE.Box3[];
  shootables: THREE.Object3D[];
  cameraSpots: CamSpot[];
  /** Cômodo que cada câmera vigia (mesma ordem de cameraSpots). */
  cameraRooms: RoomName[];
  spawn: { position: THREE.Vector3; yaw: number };
  doors: Record<DoorName, Door>;
  /** Itens e objetos que o roteiro usa, por nome. */
  props: Record<string, THREE.Object3D>;
  monitorScreens: THREE.Mesh[];
  entity: THREE.Group;
  mannequins: Mannequin[];
  nav: NavGrid;
  /** Refaz a grade de navegação (chamar quando uma porta abre). */
  rebuildNav(): void;
  setPower(on: boolean): void;
  /**
   * 'normal': como o setPower manda · 'blackout': casa sem luz nenhuma (chegada)
   * · 'memoria': 1998 nos flashbacks (tudo aceso, sem as escritas, TV ligada).
   */
  setMode(mode: 'normal' | 'blackout' | 'memoria' | 'memoriaNoite'): void;
  /** Escritas do tio nas paredes (somem nos flashbacks antigos). */
  writings: THREE.Object3D[];
  /** Câmera está segurando ele: a animação trava no meio do passo. */
  setEntityFrozen(frozen: boolean): void;
  breakLamp(name: LampName): void;
  flickerLamp(name: LampName, seconds: number): void;
  update(dt: number, time: number): void;
}

interface PropData {
  name: string;
  size: [number, number, number];
  groups: { mat: string; positions: number[]; normals: number[]; uvs: number[] }[];
}

export function buildLevel(scene: THREE.Scene): Level {
  const colliders: THREE.Box3[] = [];
  const staticColliders: THREE.Box3[] = [];
  const shootables: THREE.Object3D[] = [];
  const lamps = new Map<LampName, Lamp>();
  const mannequins: Mannequin[] = [];
  const props: Record<string, THREE.Object3D> = {};

  // --- Materiais (texturas "foto low-res" em Textures.ts) ---
  const M = createMaterials();
  const wallMat = M.plaster;
  const wallpaper = M.wallpaper;
  const woodFloor = M.woodFloor;
  const ceilMat = M.ceiling;
  const woodMat = M.wood;
  const darkWood = M.darkWood;
  const doorMat = M.door;
  const white = M.enamel;
  const metal = M.metal;
  const fabric = M.fabric;
  const dirt = M.dirt;

  /** Caixa com UV no tamanho real quando o material pede (userData.tile). */
  const boxMesh = (w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material) => {
    const geo = new THREE.BoxGeometry(w, h, d);
    const tile = (mat.userData as { tile?: [number, number] | null }).tile;
    if (tile) applyWorldUV(geo, new THREE.Vector3(x, y, z), tile);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    return m;
  };

  const addCollider = (b: THREE.Box3) => { colliders.push(b); staticColliders.push(b); };

  const solid = (mesh: THREE.Mesh) => {
    scene.add(mesh);
    mesh.updateMatrixWorld();
    addCollider(new THREE.Box3().setFromObject(mesh));
    shootables.push(mesh);
    return mesh;
  };

  const box = (w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material) =>
    solid(boxMesh(w, h, d, x, y, z, mat));

  /** Só enfeite (sem colisão). */
  const deco = (w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material) => {
    const m = boxMesh(w, h, d, x, y, z, mat);
    scene.add(m);
    shootables.push(m);
    return m;
  };

  // --- Móveis esculpidos (tools/gerar-modelos.mjs) ---------------------------
  // A caixa original continua lá como colisão/alvo de tiro, só que invisível; o
  // móvel esculpido aparece por cima quando o arquivo carrega. Se não carregar,
  // as caixas continuam visíveis e o jogo funciona igual.
  const HIDDEN = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
  const propCache = new Map<string, Promise<PropData>>();
  const sculpted = (
    name: string, x: number, y0: number, z: number,
    hide: THREE.Mesh[], rotY = 0, scale: [number, number, number] = [1, 1, 1],
  ) => {
    let pr = propCache.get(name);
    if (!pr) {
      pr = fetch(`/models/gerados/moveis/${name}.json`).then((r) => {
        if (!r.ok) throw new Error(`${name}: ${r.status}`);
        return r.json() as Promise<PropData>;
      });
      propCache.set(name, pr);
    }
    pr.then((d) => {
      const g = new THREE.Group();
      const ou = Math.random() * 3, ov = Math.random() * 3;
      for (const grp of d.groups) {
        const mat = (M as unknown as Record<string, THREE.Material>)[grp.mat] ?? M.wood;
        const tile = (mat.userData as { tile?: [number, number] | null }).tile ?? [1, 1];
        const uv = new Float32Array(grp.uvs.length);
        for (let i = 0; i < uv.length; i += 2) {
          uv[i] = grp.uvs[i] / tile[0] + ou;
          uv[i + 1] = grp.uvs[i + 1] / tile[1] + ov;
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(grp.positions, 3));
        geo.setAttribute('normal', new THREE.Float32BufferAttribute(grp.normals, 3));
        geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
        g.add(new THREE.Mesh(geo, mat));
      }
      g.position.set(x, y0, z);
      g.rotation.y = rotY;
      g.scale.set(...scale);
      scene.add(g);
      for (const h of hide) h.material = HIDDEN;
    }).catch((e) => console.warn('móvel esculpido não carregou, ficando com a caixa:', e));
  };

  /** Parede reta com vãos (gaps em coordenadas ao longo da parede). Põe a verga em cima de cada vão. */
  const wall = (x1: number, z1: number, x2: number, z2: number, gaps: [number, number][] = [], mat: THREE.Material = wallMat) => {
    const horiz = z1 === z2;
    const a = horiz ? Math.min(x1, x2) : Math.min(z1, z2);
    const b = horiz ? Math.max(x1, x2) : Math.max(z1, z2);
    // nas pontas da parede estica meia espessura pra fechar as quinas
    const seg = (s: number, e: number, y0: number, h: number) => {
      const s2 = s === a ? s - WALL_T / 2 : s;
      const e2 = e === b ? e + WALL_T / 2 : e;
      const len = e2 - s2;
      const mid = (s2 + e2) / 2;
      if (horiz) box(len, h, WALL_T, mid, y0 + h / 2, z1, mat);
      else box(WALL_T, h, len, x1, y0 + h / 2, mid, mat);
    };
    let cur = a;
    for (const [g1, g2] of [...gaps].sort((p, q) => p[0] - q[0])) {
      if (g1 > cur) seg(cur, g1, 0, WALL_H);
      seg(g1, g2, DOOR_H, WALL_H - DOOR_H);
      cur = g2;
    }
    if (cur < b) seg(cur, b, 0, WALL_H);
  };

  // --- Chão / teto ---
  const plane = (w: number, d: number, x: number, y: number, z: number, mat: THREE.Material, up = true) => {
    const geo = new THREE.PlaneGeometry(w, d);
    const tile = (mat.userData as { tile?: [number, number] | null }).tile;
    if (tile) {
      const uv = geo.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * w + x) / tile[0], (uv.getY(i) * d + z) / tile[1]);
    }
    const p = new THREE.Mesh(geo, mat);
    p.rotation.x = up ? -Math.PI / 2 : Math.PI / 2;
    p.position.set(x, y, z);
    scene.add(p);
    shootables.push(p);
    return p;
  };
  plane(40, 40, 0, -0.01, 0, dirt);                    // terreno
  plane(18, 20, 0, 0, -2, woodFloor);                  // casa (madeira)
  plane(5, 8, -6.5, 0.002, 4, M.kitchenTile);          // cozinha (piso frio)
  plane(5, 5, -0.5, 0.002, -4.5, M.bathTile);          // banheiro
  plane(6, 3, 0, 0.002, 9.5, woodFloor);               // varanda
  plane(18, 20, 0, WALL_H, -2, ceilMat, false);        // teto

  // --- Paredes ---
  // Externas
  wall(-9, 8, 9, 8, [[-0.7, 0.7]]);                    // sul (porta da frente)
  wall(-9, -12, -9, 8, [[4.0, 5.4]]);                  // oeste (porta dos fundos)
  wall(9, -10, 9, 8);                                  // leste
  wall(-9, -12, -3, -12);                              // fundo do porão
  wall(2, -10, 9, -10);                                // fundo do quarto
  // Corredor
  wall(-9, 0, 9, 0, [[-7.2, -5.4], [-0.9, 0.9], [5.6, 7.0]], wallpaper);
  wall(-9, -2, 9, -2, [[-7.0, -5.6], [-1.2, 0.2], [3.0, 4.6]], wallpaper);
  // Divisórias
  wall(-4, 0, -4, 8, [], wallpaper);
  wall(4, 0, 4, 8, [], wallpaper);
  wall(-3, -12, -3, -2);
  wall(2, -10, 2, -2, [], wallpaper);
  wall(-3, -7, 2, -7);

  // Varanda: guarda-corpo
  const rail = (x1: number, z1: number, x2: number, z2: number) => {
    const horiz = z1 === z2;
    const len = horiz ? Math.abs(x2 - x1) : Math.abs(z2 - z1);
    box(horiz ? len : 0.08, 0.9, horiz ? 0.08 : len, (x1 + x2) / 2, 0.45, (z1 + z2) / 2, darkWood);
  };
  rail(-3, 8, -3, 11);
  rail(3, 8, 3, 11);
  rail(-3, 11, -0.8, 11);
  rail(0.8, 11, 3, 11);
  // escadinha da varanda: parede invisível pro jogador não sair
  addCollider(new THREE.Box3(new THREE.Vector3(-0.8, 0, 11), new THREE.Vector3(0.8, 2, 11.3)));

  // --- Portas ---
  const doors: Record<DoorName, Door> = {
    // Todas abrem PRA DENTRO do cômodo (frente → sala, escritório → escritório,
    // porão → porão, fundos → cozinha). A folha para a 90°, encostada.
    frente: new Door(-0.7, 8, 1.4, 'x', Math.PI / 2, doorMat, scene),
    escritorio: new Door(5.6, 0, 1.4, 'x', -Math.PI / 2, doorMat, scene),
    porao: new Door(-7.0, -2, 1.4, 'x', Math.PI / 2, doorMat, scene),
    fundos: new Door(-9, 4.0, 1.4, 'z', Math.PI / 2, doorMat, scene),
  };
  for (const d of Object.values(doors)) {
    addCollider(d.collider);
    shootables.push(d.pivot);
  }

  // --- Móveis ---
  // Sala
  const sofa = box(2.4, 0.45, 0.9, 0, 0.225, 4.5, fabric);           // sofá (assento)
  const sofaBack = deco(2.4, 0.5, 0.2, 0, 0.7, 4.95, fabric);        // encosto
  sculpted('sofa', 0, 0, 4.5, [sofa, sofaBack]);
  sculpted('rack', 0, 0, 1.0, [box(1.6, 0.6, 0.5, 0, 0.3, 1.0, darkWood)]);
  const tv = box(0.8, 0.6, 0.5, 0, 0.9, 1.0, M.darkPlastic);
  const tvScr = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.46), new THREE.MeshStandardMaterial({ color: 0x0a0c0a, emissive: 0x0b140e, roughness: 0.2 }));
  tvScr.position.z = 0.251;
  tv.add(tvScr);
  sculpted('tv', 0, 0.6, 1.0, [tv]);
  sculpted('estante', 3.55, 0, 6.5, [box(0.6, 1.8, 1.2, 3.55, 0.9, 6.5, darkWood)]);
  // mesinha do telefone, do lado do sofá (dá pra ver a secretária assim que entra na sala)
  sculpted('mesinha', -1.65, 0, 4.55, [box(0.6, 0.7, 0.6, -1.65, 0.35, 4.55, woodMat)]);
  deco(1.8, 0.01, 1.2, 0, 0.005, 3.0, M.rug); // tapete

  // Cozinha
  sculpted('bancada', -6.2, 0, 7.6, [box(3.4, 0.9, 0.6, -6.2, 0.45, 7.6, white)]);
  sculpted('geladeira', -8.55, 0, 7.55, [box(0.7, 1.8, 0.7, -8.55, 0.9, 7.55, white)]);
  sculpted('mesa', -6.5, 0, 3.6, [box(1.4, 0.75, 0.9, -6.5, 0.375, 3.6, woodMat)]);
  sculpted('cadeira', -6.5, 0, 2.8, [box(0.4, 0.45, 0.4, -6.5, 0.225, 2.8, woodMat)]);
  sculpted('cadeira', -6.5, 0, 4.4, [box(0.4, 0.45, 0.4, -6.5, 0.225, 4.4, woodMat)], Math.PI);
  box(1.2, 0.8, 0.5, -8.65, 1.9, 1.2, white);           // armário de parede
  // Escritório
  sculpted('mesaEscritorio', 6.5, 0, 6.8, [box(2.4, 0.75, 0.8, 6.5, 0.375, 6.8, darkWood)]);
  sculpted('cadeiraEscritorio', 6.5, 0, 5.9, [box(0.5, 0.45, 0.5, 6.5, 0.225, 5.9, fabric)], 0.35);
  sculpted('rackSistema', 8.55, 0, 4.0, [box(0.7, 2.0, 0.6, 8.55, 1.0, 4.0, metal)]);
  sculpted('arquivo', 4.35, 0, 2.0, [box(0.5, 1.4, 1.6, 4.35, 0.7, 2.0, darkWood)]);
  const monitorScreens: THREE.Mesh[] = [];
  const monMat = M.darkPlastic;
  for (const [x, y] of [[5.75, 1.0], [6.5, 1.05], [7.25, 1.0]]) {
    deco(0.6, 0.45, 0.4, x, y, 7.0, monMat);
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.36), new THREE.MeshBasicMaterial({ color: 0x050605 }));
    scr.position.set(x, y, 6.79);
    scr.rotation.y = Math.PI;
    scr.layers.set(LAYERS.VIEWMODEL); // só o jogador vê (as câmeras não, senão a tela desenharia a si mesma)
    scene.add(scr);
    monitorScreens.push(scr);
  }
  // Luzinhas do rack
  const rackLeds = new THREE.MeshBasicMaterial({ color: 0x103010 });
  for (let i = 0; i < 6; i++) {
    const led = new THREE.Mesh(new THREE.PlaneGeometry(0.03, 0.03), rackLeds);
    led.position.set(8.19, 0.6 + i * 0.22, 3.85 + (i % 2) * 0.2);
    led.rotation.y = -Math.PI / 2;
    scene.add(led);
  }
  props.rackLeds = new THREE.Object3D();
  props.rackLeds.userData.mat = rackLeds;

  // Quarto
  sculpted('cama', 7.6, 0, -7.5, [
    box(1.6, 0.5, 2.2, 7.6, 0.25, -7.5, darkWood),
    deco(1.5, 0.12, 2.1, 7.6, 0.56, -7.5, M.sheet),
    deco(1.4, 0.6, 0.12, 7.6, 0.8, -8.55, darkWood),   // cabeceira
  ]);
  sculpted('criadoMudo', 8.55, 0, -9.45, [box(0.5, 0.6, 0.5, 8.55, 0.3, -9.45, woodMat)]);
  sculpted('guardaRoupa', 2.5, 0, -8.6, [box(0.8, 2.0, 1.6, 2.5, 1.0, -8.6, darkWood)]);
  sculpted('comoda', 8.6, 0, -3.0, [box(1.0, 0.8, 0.5, 8.6, 0.4, -3.0, woodMat)]);

  // Banheiro
  sculpted('banheira', -2.2, 0, -5.6, [box(1.4, 0.6, 2.6, -2.2, 0.3, -5.6, white)]);
  sculpted('pia', 1.6, 0, -6.65, [box(0.6, 0.9, 0.45, 1.6, 0.45, -6.65, white)]);
  sculpted('vaso', 0.2, 0, -6.55, [box(0.45, 0.5, 0.6, 0.2, 0.25, -6.55, white)]);
  const mirror = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.7), new THREE.MeshStandardMaterial({ color: 0x223035, metalness: 1, roughness: 0.15 }));
  mirror.position.set(1.6, 1.5, -6.89);
  scene.add(mirror);

  // Porão
  sculpted('estanteMetal', -8.6, 0, -8.0, [box(0.6, 2.0, 4.0, -8.6, 1.0, -8.0, metal)]);
  for (let i = 0; i < 4; i++) {
    const y = 0.35 + i * 0.5, z = -9.4 + (i % 3) * 1.1;
    sculpted('caixa', -8.6, y - 0.125 + 0.005, z, [deco(0.5, 0.25, 0.4, -8.6, y, z, M.cardboard)], i * 0.3, [0.62, 0.31, 0.5]);
  }
  sculpted('caixa', -3.9, 0, -11.3, [box(0.8, 0.8, 0.8, -3.9, 0.4, -11.3, M.cardboard)], 0.05);   // caixas de papelão
  sculpted('caixa', -3.9, 0.8, -11.3, [box(0.8, 0.8, 0.8, -3.9, 1.2, -11.3, M.cardboard)], -0.12);
  sculpted('caixa', -4.8, 0, -11.4, [box(0.7, 0.7, 0.7, -4.8, 0.35, -11.4, M.cardboard)], 0.3, [0.875, 0.875, 0.875]);
  sculpted('bancadaPorao', -5.5, 0, -7.0, [box(1.6, 0.9, 0.8, -5.5, 0.45, -7.0, darkWood)]);
  const tvMat = M.darkPlastic;
  const tvScreen = new THREE.MeshStandardMaterial({ color: 0x0a0d0a, emissive: 0x0c1a10, roughness: 0.2 });
  for (const [x, y] of [[-7.4, 0.25], [-6.7, 0.25], [-7.05, 0.75]]) {
    const t = box(0.6, 0.5, 0.5, x, y, -11.6, tvMat);
    sculpted('tv', x, y - 0.25, -11.6, [t], 0, [0.75, 0.83, 1]);
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.36), tvScreen);
    scr.position.set(0, 0, 0.251);
    t.add(scr);
  }

  // --- Itens ---
  const keyMesh = (x: number, y: number, z: number, color = 0xb89a40) => {
    const k = new THREE.Mesh(
      new THREE.BoxGeometry(0.09, 0.012, 0.03),
      new THREE.MeshStandardMaterial({ color, metalness: 0.9, roughness: 0.3, emissive: 0x2a2000 }),
    );
    k.position.set(x, y + 0.006, z);
    k.rotation.y = Math.random() * Math.PI;
    scene.add(k);
    return k;
  };
  const noteMesh = (x: number, y: number, z: number) => {
    const n = new THREE.Mesh(new THREE.PlaneGeometry(0.21, 0.15), M.note);
    n.rotation.x = -Math.PI / 2;
    n.rotation.z = Math.random() - 0.5;
    n.position.set(x, y + 0.002, z);
    scene.add(n);
    return n;
  };
  const ammoMesh = (x: number, y: number, z: number) => {
    const a = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.08, 0.1), new THREE.MeshStandardMaterial({ color: 0x3d4a2c, roughness: 0.7, emissive: 0x070a04 }));
    a.position.set(x, y + 0.04, z);
    scene.add(a);
    return a;
  };

  props.chaveEscritorio = keyMesh(-6.2, 0.75, 3.7);
  props.chavePorao = keyMesh(8.55, 0.6, -9.45);
  props.chaveFundos = keyMesh(7.4, 0.75, 6.55, 0x9a9a9a);
  props.bilhete1 = noteMesh(-5.4, 0.9, 7.55);
  props.bilhete2 = noteMesh(6.0, 0.75, 6.6);
  props.bilhete3 = noteMesh(7.3, 0.62, -6.8);
  props.bilhete4 = noteMesh(0.2, 0.5, -6.55);
  props.bilhete5 = noteMesh(-5.0, 0.9, -6.9);
  props.recibo = noteMesh(-5.65, 0.9, -6.55); // nota fiscal da Vídeo Central
  props.municao1 = ammoMesh(1.6, 0.9, -6.65);
  props.municao2 = ammoMesh(5.4, 0.75, 6.6);
  props.municao3 = ammoMesh(-4.8, 0.7, -11.4);

  const tape = new THREE.Group();
  tape.add(new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.026, 0.105), new THREE.MeshStandardMaterial({ color: 0x0c0c0c, roughness: 0.5 })));
  const label = new THREE.Mesh(new THREE.PlaneGeometry(0.13, 0.05), new THREE.MeshStandardMaterial({ map: tapeLabelTexture(), emissive: 0x111111 }));
  label.rotation.x = -Math.PI / 2;
  label.position.y = 0.0135;
  tape.add(label);
  tape.position.set(-5.8, 0.913, -7.0);
  tape.rotation.y = 0.3;
  scene.add(tape);
  props.fita = tape;
  props.rack = new THREE.Object3D();
  props.rack.position.set(8.15, 1.2, 4.0);

  // --- Pilhas / carregadores (bateria do celular) ---
  const batteryMat = new THREE.MeshStandardMaterial({ color: 0x2a2f35, roughness: 0.5, emissive: 0x0a1206 });
  const stripeMat = new THREE.MeshStandardMaterial({ color: 0xb8a030, roughness: 0.4, emissive: 0x201800 });
  const pilha = (id: string, x: number, y: number, z: number) => {
    const g = new THREE.Group();
    for (const dx of [-0.018, 0.018]) {
      const cell = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.05, 10), batteryMat);
      cell.rotation.z = Math.PI / 2;
      cell.position.set(0, 0.014, dx);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.0141, 0.0141, 0.012, 10), stripeMat);
      cap.rotation.z = Math.PI / 2;
      cap.position.set(0.02, 0.014, dx);
      g.add(cell, cap);
    }
    g.position.set(x, y, z);
    g.rotation.y = Math.random() * Math.PI;
    scene.add(g);
    props[id] = g;
  };
  pilha('pilha1', -4.9, 0.9, 7.62);   // bancada da cozinha
  pilha('pilha2', 4.35, 1.4, 2.2);    // em cima do arquivo do escritório
  pilha('pilha3', 8.6, 0.8, -3.05);   // cômoda do quarto
  pilha('pilha4', -6.3, 0.9, -6.75);  // bancada do porão
  pilha('pilha5', -2.2, 0.6, -4.45);  // borda da banheira

  // --- Secretária eletrônica (sala, na mesinha) ---
  const machine = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.07, 0.17), M.darkPlastic);
  machine.position.set(-1.65, 0.735, 4.5);
  machine.rotation.y = 0.3;
  scene.add(machine);
  const machineLed = new THREE.MeshBasicMaterial({ color: 0xff2020 });
  let ledOff = false;
  const led = new THREE.Mesh(new THREE.PlaneGeometry(0.018, 0.018), machineLed);
  led.rotation.x = -Math.PI / 2;
  led.position.set(0.07, 0.036, 0.04);
  machine.add(led);
  props.secretaria = machine;
  props.secretaria.userData.ledOff = () => { ledOff = true; };

  // --- Rádio velho (cozinha) ---
  const radio = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.17, 0.12), M.darkWood);
  radio.position.set(-7.35, 0.985, 7.6);
  radio.rotation.y = 0.15;
  const grill = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 0.11), new THREE.MeshStandardMaterial({ color: 0x1a1a18, roughness: 1 }));
  grill.position.set(-0.07, 0, 0.061);
  const dial = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.03), new THREE.MeshBasicMaterial({ color: 0x3a3218 }));
  dial.position.set(0.08, 0.03, 0.061);
  radio.add(grill, dial);
  scene.add(radio);
  props.radio = radio;
  props.radio.userData.dial = dial.material;

  // --- Videocassete em cima das TVs do porão ---
  const vcr = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.08, 0.3), M.darkPlastic);
  vcr.position.set(-7.05, 1.04, -11.55);
  scene.add(vcr);
  props.vcr = vcr;

  // --- Escritas do tio nas paredes ---
  const writings: THREE.Object3D[] = [];
  const writing = (text: string, x: number, y: number, z: number, rotY: number, w: number, color: string, size = 46) => {
    const tex = writingTexture(text, color, size);
    const aspect = tex.image.width / tex.image.height;
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(w, w / aspect),
      new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 1, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }),
    );
    mesh.position.set(x, y, z);
    mesh.rotation.y = rotY;
    scene.add(mesh);
    writings.push(mesh);
  };
  writing('ELE SÓ EXISTE NA TELA', -3.2, 1.55, -1.885, 0, 2.2, '#1a0b08');
  writing('NÃO DORME  NÃO DORME\nNÃO DORME  NÃO DORME', 8.885, 1.7, -6.3, -Math.PI / 2, 2.0, '#2a0a06');
  writing('QUEIMA A FITA', -5.2, 1.75, -11.885, 0, 1.8, '#3a0705');
  writing('ATRÁS', 1.6, 1.5, -6.875, 0, 0.32, '#5a0a08', 60);
  writing('||||  ||||  ||||  ||||  |||\n31/10   31/10   31/10', -3.885, 1.45, 5.0, Math.PI / 2, 1.6, '#1d140c');
  writing('NUNCA DESLIGA AS CÂMERAS', 8.885, 2.35, 4.0, -Math.PI / 2, 1.7, '#1a0b08');

  // --- Composição: objetos que contam a história sem texto ---------------------
  const picture = (draw: (g: CanvasRenderingContext2D, w: number, h: number) => void, w: number, h: number, px = 128) => {
    const [c, g] = canvas(px, Math.round((px * h) / w));
    draw(g, c.width, c.height);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.magFilter = THREE.NearestFilter;
    return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: t, roughness: 0.8 }));
  };
  // porta-retrato na sala: o tio e o Davi pequeno, data laranja da câmera no canto
  const frame = deco(0.42, 0.34, 0.03, -2.2, 1.65, 7.93, darkWood);
  const photo = picture((g, w, h) => {
    const sky = g.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#c8a070'); sky.addColorStop(1, '#6a5038');
    g.fillStyle = sky; g.fillRect(0, 0, w, h);
    g.fillStyle = '#4a3a2c'; g.fillRect(0, h * 0.62, w, h);                    // varanda
    g.fillStyle = '#3a2e24'; g.fillRect(w * 0.08, h * 0.15, w * 0.12, h * 0.5); // porta
    const person = (x: number, top: number, s: number, shirt: string) => {
      g.fillStyle = '#d0a888'; g.beginPath(); g.arc(x, top, 6 * s, 0, 7); g.fill();
      g.fillStyle = shirt; g.fillRect(x - 7 * s, top + 6 * s, 14 * s, 20 * s);
      g.fillStyle = '#3a3a44'; g.fillRect(x - 6 * s, top + 26 * s, 12 * s, 16 * s);
    };
    person(w * 0.45, h * 0.28, 1.15, '#6a5038');
    person(w * 0.62, h * 0.5, 0.7, '#b0342e');
    g.fillStyle = 'rgba(0,0,0,0.85)';                                            // vulto atrás da janela
    g.fillRect(w * 0.82, h * 0.2, w * 0.07, h * 0.32);
    g.fillStyle = '#ff8a20'; g.font = 'bold 9px monospace';
    g.fillText("'98 10 24", w * 0.6, h * 0.94);
  }, 0.36, 0.28, 96);
  photo.position.set(-2.2, 1.65, 7.91);
  photo.rotation.y = Math.PI;
  scene.add(photo);
  frame.rotation.z = 0.04;

  // desenho de criança preso na geladeira: "EU, O TIO E O MOÇO"
  const drawing = picture((g, w, h) => {
    g.fillStyle = '#ece6d6'; g.fillRect(0, 0, w, h);
    g.lineWidth = 2.5;
    g.strokeStyle = '#3060c0'; g.strokeRect(w * 0.15, h * 0.35, w * 0.45, h * 0.4);         // casa
    g.beginPath(); g.moveTo(w * 0.12, h * 0.37); g.lineTo(w * 0.375, h * 0.12); g.lineTo(w * 0.63, h * 0.37); g.stroke();
    g.strokeStyle = '#c03020';
    const stick = (x: number, y: number, s: number) => {
      g.beginPath(); g.arc(x, y, 5 * s, 0, 7); g.stroke();
      g.beginPath(); g.moveTo(x, y + 5 * s); g.lineTo(x, y + 20 * s); g.moveTo(x - 7 * s, y + 10 * s); g.lineTo(x + 7 * s, y + 10 * s);
      g.moveTo(x, y + 20 * s); g.lineTo(x - 5 * s, y + 30 * s); g.moveTo(x, y + 20 * s); g.lineTo(x + 5 * s, y + 30 * s); g.stroke();
    };
    stick(w * 0.27, h * 0.5, 1); stick(w * 0.44, h * 0.6, 0.7);
    g.fillStyle = '#111';                                                                     // o moço: rabiscado com força
    for (let i = 0; i < 60; i++) g.fillRect(w * 0.7 + Math.random() * w * 0.12, h * 0.2 + Math.random() * h * 0.6, 3, 3);
    g.fillStyle = '#fff'; g.fillRect(w * 0.73, h * 0.28, 3, 2); g.fillRect(w * 0.78, h * 0.28, 3, 2);
    g.fillStyle = '#2a8a2a'; g.font = 'bold 11px "Comic Sans MS", cursive';
    g.fillText('EU, O TIO E O MOÇO', w * 0.08, h * 0.95);
  }, 0.3, 0.22, 128);
  drawing.position.set(-8.45, 1.3, 7.19);
  drawing.rotation.set(0, Math.PI, 0.06);
  scene.add(drawing);

  // calendário da cozinha: outubro de 1998, o 31 circulado várias vezes
  const calendar = picture((g, w, h) => {
    g.fillStyle = '#e8e0cc'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#a02020'; g.fillRect(0, 0, w, h * 0.16);
    g.fillStyle = '#fff'; g.font = 'bold 12px Arial'; g.fillText('OUTUBRO 1998', 8, h * 0.12);
    g.fillStyle = '#333'; g.font = '9px Arial';
    for (let d = 1; d <= 31; d++) {
      const i = d + 3, cx = 6 + (i % 7) * (w - 12) / 7, cy = h * 0.28 + Math.floor(i / 7) * h * 0.14;
      g.fillText(String(d), cx, cy);
      if (d >= 24 && d < 31) { g.strokeStyle = '#222'; g.beginPath(); g.moveTo(cx - 2, cy - 8); g.lineTo(cx + 10, cy + 2); g.stroke(); } // dias riscados
      if (d === 31) { g.strokeStyle = '#c01010'; g.lineWidth = 1.5; for (let k = 0; k < 4; k++) { g.beginPath(); g.ellipse(cx + 5, cy - 3, 9 + k, 7 + k * 0.5, k * 0.2, 0, 7); g.stroke(); } }
    }
  }, 0.36, 0.48, 128);
  calendar.position.set(-8.91, 1.55, 2.3);
  calendar.rotation.y = Math.PI / 2;
  scene.add(calendar);

  // cadeira virada pro canto da sala (o tio sentava ali vigiando o canto)
  sculpted('cadeira', 3.3, 0, 0.75, [box(0.4, 0.45, 0.4, 3.3, 0.225, 0.75, woodMat)], 2.35);

  // carrinho de brinquedo no chão do quarto (era o quarto do Davi naquela semana)
  const toy = new THREE.Group();
  const toyBody = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.05, 0.08), new THREE.MeshStandardMaterial({ color: 0xb02a20, roughness: 0.5 }));
  toyBody.position.y = 0.04;
  const toyTop = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.04, 0.07), toyBody.material);
  toyTop.position.set(-0.01, 0.08, 0);
  toy.add(toyBody, toyTop);
  for (const [x, z] of [[-0.05, 0.04], [0.05, 0.04], [-0.05, -0.04], [0.05, -0.04]]) {
    const w = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.012, 8), M.darkPlastic);
    w.rotation.x = Math.PI / 2;
    w.position.set(x, 0.018, z);
    toy.add(w);
  }
  toy.position.set(5.2, 0, -4.2);
  toy.rotation.y = 0.7;
  scene.add(toy);

  // porão: tripé com a filmadora apontada pra uma cadeira (onde o tio gravou a FITA 03)
  sculpted('tripe', -5.5, 0, -8.9, [deco(0.4, 1.5, 0.4, -5.5, 0.75, -8.9, M.darkPlastic)], Math.PI);
  sculpted('cadeira', -5.5, 0, -10.4, [box(0.4, 0.45, 0.4, -5.5, 0.225, -10.4, woodMat)], 0);
  const recLed = new THREE.Mesh(new THREE.SphereGeometry(0.008, 6, 4), new THREE.MeshBasicMaterial({ color: 0xff2020 }));
  recLed.position.set(-5.45, 1.5, -9.08);
  scene.add(recLed);

  // quadro de luz no fim do corredor (oeste)
  const quadro = new THREE.Group();
  const qBox = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.55, 0.42), M.metal);
  const qDoor = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.5, 0.38), new THREE.MeshStandardMaterial({ color: 0x8a8a80, roughness: 0.6, metalness: 0.4 }));
  qDoor.position.set(0.05, 0, 0.0);
  quadro.add(qBox, qDoor);
  quadro.position.set(-8.88, 1.5, -1.0);
  scene.add(quadro);
  props.quadro = quadro;
  props.quadro.userData.open = () => { qDoor.position.set(0.22, 0, 0.19); qDoor.rotation.y = -1.4; };

  // lata de fusíveis em cima da bancada da cozinha
  const fus = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.1, 10), new THREE.MeshStandardMaterial({ color: 0x9a7a3a, metalness: 0.6, roughness: 0.4 }));
  fus.position.set(-5.5, 0.95, 7.62);
  scene.add(fus);
  props.fusivel = fus;

  // o revólver do tio, em cima da mesa do escritório
  const revolver = new THREE.Group();
  const rv = revolverModel();
  rv.rotation.z = Math.PI / 2; // deitado de lado na mesa
  rv.position.y = 0.016;
  revolver.add(rv);
  revolver.position.set(5.4, 0.752, 6.9);
  revolver.rotation.y = 0.6;
  scene.add(revolver);
  props.revolver = revolver;

  // TV da sala ligada nos flashbacks
  props.tvSala = tv;

  // --- Janelas com luar (luz fria contra a luz quente das lâmpadas) ---
  const winTex = windowTexture();
  const window_ = (x: number, y: number, z: number, rotY: number, w: number, h: number) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: winTex, color: 0x9ab0d8 }));
    m.position.set(x, y, z);
    m.rotation.y = rotY;
    scene.add(m);
  };
  window_(-2.4, 1.5, 7.885, Math.PI, 1.1, 1.0);
  window_(2.4, 1.5, 7.885, Math.PI, 1.1, 1.0);
  window_(-6.2, 1.75, 7.885, Math.PI, 0.9, 0.7);
  window_(8.885, 1.6, -5.0, -Math.PI / 2, 1.0, 0.9);
  window_(8.885, 1.5, 1.6, -Math.PI / 2, 1.0, 0.9);
  window_(-8.885, 2.25, -4.0, Math.PI / 2, 0.7, 0.3);
  const moon = new THREE.DirectionalLight(0x5a78c0, 0.14);
  moon.position.set(-4, 8, 6);
  scene.add(moon);

  // --- Poeira no ar perto das lâmpadas ---
  const dustBase: number[] = [];
  const dustAround = (x: number, z: number) => {
    for (let i = 0; i < 70; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * 1.1;
      dustBase.push(x + Math.cos(a) * r, 0.3 + Math.random() * 2.2, z + Math.sin(a) * r);
    }
  };

  // --- Luzes ---
  const lamp = (name: LampName, x: number, z: number, color: number, intensity: number, chance: number, powerMul: number, powerChance: number) => {
    const bulbMat = new THREE.MeshStandardMaterial({ color: 0x222222, emissive: color, emissiveIntensity: 1 });
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), bulbMat);
    bulb.position.set(x, WALL_H - 0.14, z);
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.1), bulbMat);
    cord.position.set(x, WALL_H - 0.06, z);
    const light = new THREE.PointLight(color, intensity, 12, 2);
    light.position.copy(bulb.position);
    scene.add(bulb, cord, light);
    // cone de luz (poeira no ar) + partículas
    const coneMat = new THREE.MeshBasicMaterial({
      map: coneTexture(), color, transparent: true, opacity: 0.05, depthWrite: false,
      blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 1.25, 2.5, 18, 1, true), coneMat);
    cone.position.set(x, WALL_H - 0.14 - 1.25, z);
    scene.add(cone);
    dustAround(x, z);
    lamps.set(name, { light, bulb: bulbMat, base: intensity, chance, offT: 0, powerMul, powerChance, broken: false, cone: coneMat });
  };
  lamp('varanda', 0, 8.45, 0xffc070, 3, 0.4, 0, 0);
  lamp('sala', 0, 3.5, 0xffd9a0, 6, 0.1, 0.25, 1.5);
  lamp('cozinha', -6.5, 4, 0xf0ffe0, 5, 0.2, 0, 0);
  lamp('corredorA', -5, -1, 0xfff0d0, 2.5, 0.6, 0, 0);
  lamp('corredorB', 5, -1, 0xfff0d0, 2.5, 0.9, 0, 0);
  lamp('escritorio', 6.5, 4, 0xffe0b0, 4, 0.05, 0, 0);
  lamp('quarto', 5.5, -6, 0xffc890, 2.5, 0.3, 0, 0);
  lamp('banheiro', -0.5, -4.5, 0xe0f0ff, 3, 2.5, 0, 0);
  lamp('porao', -6, -7, 0xff8870, 4, 0.5, 0.7, 2.5);

  const dust = new THREE.Points(
    new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(dustBase.slice(), 3)),
    new THREE.PointsMaterial({ color: 0xd8d0b8, size: 0.018, transparent: true, opacity: 0.35, depthWrite: false }),
  );
  dust.frustumCulled = false;
  scene.add(dust);

  const emergency: THREE.PointLight[] = [];
  for (const [x, z] of [[0, -1], [-6.5, 1], [6.5, 1], [-6, -11]]) {
    const l = new THREE.PointLight(0xff1a10, 0, 9, 2);
    l.position.set(x, 2.5, z);
    scene.add(l);
    emergency.push(l);
  }

  const street = new THREE.PointLight(0x7f90c0, 8, 0, 2);
  street.position.set(-2, 4, 15);
  scene.add(street);
  scene.add(new THREE.HemisphereLight(0x8090a0, 0x201a14, 0.15));

  // --- Manequins ---
  const mannequin = (name: string, x: number, z: number, rotY: number, variant: MannequinVariant = 'normal') => {
    const holder = new THREE.Group();
    holder.position.set(x, 0, z);
    holder.rotation.y = rotY;
    const pivot = new THREE.Group();
    holder.add(pivot);
    const mat = M.mannequin.clone(); // cada um tem o seu (pisca vermelho ao levar tiro)
    pivot.add(buildMannequin(mat, variant, Math.random));
    scene.add(holder);
    shootables.push(holder);
    const collider = new THREE.Box3();
    colliders.push(collider);

    const m: Mannequin = { name, variant, holder, pivot, mat, collider, health: 3, flashT: 0, fallT: -1, hitCooldown: 0 };
    syncMannequinCollider(m);
    holder.userData.damage = (amount: number) => {
      if (m.health <= 0) return;
      m.health -= amount;
      m.flashT = 0.12;
      m.hitCooldown = Math.max(m.hitCooldown, 0.4);
      if (m.health <= 0) {
        m.fallT = 0;
        m.collider.makeEmpty();
      }
    };
    mannequins.push(m);
  };
  mannequin('sala', 2.6, 5.6, -2.4);
  mannequin('cozinha', -8.3, 1.0, 0.7, 'semBraco');
  mannequin('quarto', 8.4, -4.2, -1.4, 'bracosAbertos');
  mannequin('porao1', -7.5, -10.4, 0.3);
  mannequin('porao2', -4.2, -9.0, -0.6, 'semCabeca');
  mannequin('porao3', -7.9, -4.4, 1.0);
  mannequin('banheiro', 0, 0, 0, 'alcancando'); // fica escondido até o susto do banheiro
  const hidden = mannequins[mannequins.length - 1];
  hidden.holder.position.set(-0.5, 0, -9.5); // no vão atrás do banheiro (inacessível)
  syncMannequinCollider(hidden);

  // --- Câmeras de segurança ---
  const cameraSpots: CamSpot[] = [];
  const cameraRooms: RoomName[] = [];
  const ledMat = new THREE.MeshBasicMaterial({ color: 0xff2020 });
  const secCam = (name: string, room: RoomName, pos: THREE.Vector3, target: THREE.Vector3) => {
    const g = new THREE.Group();
    g.position.copy(pos);
    g.lookAt(target);
    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.1, 0.24), M.enamel);
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.04, 12), new THREE.MeshStandardMaterial({ color: 0x050505 }));
    lens.rotation.x = Math.PI / 2;
    lens.position.z = 0.13;
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.008, 6, 6), ledMat);
    led.position.set(0.04, 0.035, 0.121);
    g.add(housing, lens, led);
    scene.add(g);
    shootables.push(g);
    const dir = target.clone().sub(pos).normalize();
    cameraSpots.push({ name, position: pos.clone().addScaledVector(dir, 0.2), target });
    cameraRooms.push(room);

    // Infravermelho: luz na camada ONLY_CAMERAS. O renderer só usa luzes cujas
    // camadas batem com as da câmera, então só as câmeras de segurança enxergam isso.
    const ir = new THREE.PointLight(0xffffff, CONFIG.cameraIR, room === 'corredor' ? 22 : 12, 1);
    // um pouco atrás da lente: quem chega perto da câmera não vira um borrão branco
    ir.position.copy(pos).addScaledVector(dir, -0.6);
    ir.layers.set(LAYERS.ONLY_CAMERAS);
    scene.add(ir);
  };
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  secCam('SALA', 'sala', v(3.75, 2.6, 7.75), v(-1, 0.6, 2));
  secCam('COZINHA', 'cozinha', v(-4.25, 2.6, 0.25), v(-7.2, 0.6, 5.5));
  secCam('CORREDOR', 'corredor', v(8.75, 2.6, -1.0), v(-8, 0.9, -1));
  secCam('ESCRITÓRIO', 'escritorio', v(4.25, 2.6, 0.25), v(7.5, 0.6, 5.5));
  secCam('QUARTO', 'quarto', v(2.25, 2.6, -2.25), v(7, 0.5, -8));
  secCam('BANHEIRO', 'banheiro', v(1.75, 2.6, -2.25), v(-1.5, 0.6, -5.5));
  secCam('PORÃO', 'porao', v(-3.25, 2.6, -11.75), v(-7.5, 0.4, -4));

  // --- O INQUILINO: só existe nas câmeras (modelo em Models.ts) ---
  let rig = buildEntity();
  const entity = new THREE.Group();
  entity.add(rig.root);
  let twitch = 0;
  let twitchT = 2;
  let entityFrozen = false;
  let entitySpeed = 0;
  const lastEntityPos = new THREE.Vector3();
  setLayer(entity, LAYERS.ONLY_CAMERAS);
  entity.visible = false;
  scene.add(entity);

  // --- Troca os modelos provisórios pelos esculpidos (public/models/gerados) ---
  (async () => {
    try {
      const baked = bakedEntity(await loadBaked('inquilino'));
      entity.clear();
      entity.add(baked.root);
      rig = baked;
      setLayer(entity, LAYERS.ONLY_CAMERAS);
    } catch (err) {
      console.info('[Level] Inquilino esculpido não encontrado, usando o provisório.', err);
    }
    const geos = new Map<MannequinVariant, THREE.BufferGeometry>();
    for (const m of mannequins) {
      try {
        let geo = geos.get(m.variant);
        if (!geo) {
          geo = bakedMannequinGeometry(await loadBaked(`manequim_${m.variant}`));
          geos.set(m.variant, geo);
        }
        m.pivot.clear();
        // sombra das emendas e dobras vem assada na cor dos vértices
        if (geo.getAttribute('color') && !(m.mat as THREE.MeshStandardMaterial).vertexColors) {
          (m.mat as THREE.MeshStandardMaterial).vertexColors = true;
          m.mat.needsUpdate = true;
        }
        m.pivot.add(new THREE.Mesh(geo, m.mat));
      } catch (err) {
        console.info(`[Level] manequim ${m.variant} esculpido não encontrado.`, err);
      }
    }
  })();

  // --- Navegação ---
  const nav = new NavGrid(-10, -13, 10, 12);
  const rebuildNav = () => nav.rebuild(staticColliders);
  rebuildNav();

  let powered = true;
  let mode: 'normal' | 'blackout' | 'memoria' | 'memoriaNoite' = 'normal';
  const tvLight = new THREE.PointLight(0x9ab8ff, 0, 5, 2);
  tvLight.position.set(0, 1.0, 1.6);
  scene.add(tvLight);
  const tvSalaMat = tvScr.material as THREE.MeshStandardMaterial;

  return {
    colliders,
    shootables,
    cameraSpots,
    cameraRooms,
    spawn: { position: new THREE.Vector3(0, 0, 10.2), yaw: 0 },
    doors,
    props,
    monitorScreens,
    entity,
    mannequins,
    nav,
    rebuildNav,

    setPower(on) {
      powered = on;
    },

    writings,

    setMode(m) {
      mode = m;
      for (const w of writings) w.visible = m !== 'memoria' && m !== 'memoriaNoite'; // 1998: ainda não tinha escrita na parede
      tvLight.visible = m === 'memoria';
      tvSalaMat.emissive.setHex(m === 'memoria' ? 0x6a86b0 : 0x0b140e);
    },

    setEntityFrozen(frozen) {
      entityFrozen = frozen;
    },

    breakLamp(name) {
      const l = lamps.get(name);
      if (l) l.broken = true;
    },

    flickerLamp(name, seconds) {
      const l = lamps.get(name);
      if (l) l.offT = seconds;
    },

    update(dt, time) {
      for (const l of lamps.values()) {
        if (mode !== 'normal') {
          const k = mode === 'memoria' ? 1 : 0;
          l.light.intensity = l.base * k * (mode === 'memoria' ? 1.15 : 0);
          l.bulb.emissiveIntensity = k;
          if (l.cone) l.cone.opacity = 0.05 * k;
          continue;
        }
        const chance = powered ? l.chance : l.powerChance;
        const mul = l.broken ? 0 : powered ? 1 : l.powerMul;
        if (l.offT > 0) l.offT -= dt;
        else if (Math.random() < chance * dt) l.offT = 0.04 + Math.random() * 0.25;
        const k = (l.offT > 0 ? 0.04 : 0.92 + 0.08 * Math.sin(time * 60 + l.base)) * mul;
        l.light.intensity = l.base * k;
        l.bulb.emissiveIntensity = k;
        if (l.cone) l.cone.opacity = 0.055 * k;
      }
      // poeira flutuando
      const dp = dust.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < dp.count; i++) {
        const y = dustBase[i * 3 + 1] + ((time * 0.02 + dustBase[i * 3] * 3.1) % 1) * 0.6;
        dp.setXYZ(i, dustBase[i * 3] + Math.sin(time * 0.3 + i) * 0.08, y > 2.6 ? y - 2.2 : y, dustBase[i * 3 + 2] + Math.cos(time * 0.27 + i) * 0.08);
      }
      dp.needsUpdate = true;
      if (mode === 'memoria') tvLight.intensity = 2.2 + Math.sin(time * 9) * 0.5 + (Math.random() < 0.05 ? 1 : 0);
      // led da secretária eletrônica piscando
      machineLed.color.setHex(Math.floor(time * 2) % 2 && !ledOff && mode === 'normal' && powered ? 0xff2020 : 0x300505);
      for (const e of emergency) {
        e.visible = !powered && mode === 'normal'; // apagada não pesa no shader
        e.intensity = powered ? 0 : 1.3 + 0.5 * Math.sin(time * 3 + e.position.x);
      }

      for (const m of mannequins) {
        m.flashT = Math.max(0, m.flashT - dt);
        m.mat.emissive.setRGB(m.flashT * 4, 0, 0);
        if (m.fallT >= 0 && m.fallT < 1) {
          m.fallT = Math.min(1, m.fallT + dt * 1.8);
          m.pivot.rotation.x = -(Math.PI / 2) * m.fallT * m.fallT;
        }
      }
      for (const d of Object.values(doors)) d.update(dt);

      // Inquilino: velocidade medida pelo quanto ele andou (teleporte não conta)
      const moved = Math.hypot(entity.position.x - lastEntityPos.x, entity.position.z - lastEntityPos.z);
      const inst = moved > 0.8 ? 0 : moved / Math.max(dt, 1e-4);
      entitySpeed += (inst - entitySpeed) * (1 - Math.exp(-10 * dt));
      lastEntityPos.copy(entity.position);
      if (!entityFrozen) {
        twitchT -= dt;
        if (twitchT <= 0) {
          twitch = (Math.random() - 0.3) * 0.9;
          twitchT = 0.8 + Math.random() * 3;
        }
        twitch *= Math.exp(-dt * 0.8);
      }
      animateEntity(rig, dt, time, entitySpeed, entityFrozen, twitch);
    },
  };
}

export function syncMannequinCollider(m: Mannequin): void {
  if (m.health <= 0) return;
  const p = m.holder.position;
  m.collider.min.set(p.x - 0.25, 0, p.z - 0.25);
  m.collider.max.set(p.x + 0.25, 1.8, p.z + 0.25);
}

// --- Texturas procedurais ----------------------------------------------------

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function tapeLabelTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(128, 48);
  g.fillStyle = '#e8e2d0';
  g.fillRect(0, 0, 128, 48);
  g.fillStyle = '#801010';
  g.font = 'bold 22px monospace';
  g.fillText('FITA 03', 14, 32);
  return finishTexture(c, 1, 1);
}

/** Gradiente vertical pro cone de luz (forte em cima, some embaixo). */
function coneTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(4, 64);
  const grad = g.createLinearGradient(0, 0, 0, 64);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.5, 'rgba(255,255,255,0.35)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 4, 64);
  return new THREE.CanvasTexture(c);
}

/**
 * Escrita à mão na parede (tinta/carvão escorrendo), letra a letra tremida.
 * O canvas tem tamanho fixo; quando a fonte manuscrita chega da internet, a textura
 * é redesenhada e encolhida pra caber no mesmo retângulo.
 */
function writingTexture(text: string, color: string, size: number): THREE.CanvasTexture {
  const lines = text.split('\n');
  const [, mg] = canvas(4, 4);
  mg.font = `${size}px ${WALL_FONT}`;
  const lh = Math.round(size * 1.6);
  const width = Math.max(...lines.map((l) => mg.measureText(l).width)) * 1.15 + 60;
  const [c, g] = canvas(Math.ceil(width), lines.length * lh + 40);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  onHandFonts(() => {
    g.clearRect(0, 0, c.width, c.height);
    g.font = `${size}px ${WALL_FONT}`;
    const need = Math.max(...lines.map((l) => g.measureText(l).width)) * 1.15 + 50;
    const k = Math.min(1, c.width / need);
    g.save();
    g.scale(k, k);
    drawScrawl(g, text, 24, 14 + (c.height / k - lines.length * lh - 30) / 2, {
      font: WALL_FONT, size, color, panic: 0.55, lineHeight: lh, drips: true, passes: 1,
    });
    g.restore();
    tex.needsUpdate = true;
  });
  return tex;
}

/** Janela à noite: vidro escuro azulado, caixilho em cruz, silhueta de galhos. */
function windowTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(64, 64);
  const grad = g.createLinearGradient(0, 0, 0, 64);
  grad.addColorStop(0, '#3a4a78');
  grad.addColorStop(1, '#0c1222');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  g.strokeStyle = '#05070c';
  g.lineWidth = 1.2;
  for (let i = 0; i < 5; i++) {
    g.beginPath();
    let x = Math.random() * 64;
    let y = 64;
    g.moveTo(x, y);
    for (let k = 0; k < 6; k++) {
      x += (Math.random() - 0.5) * 18;
      y -= 6 + Math.random() * 8;
      g.lineTo(x, y);
    }
    g.stroke();
  }
  g.fillStyle = '#1a140e';
  g.fillRect(0, 30, 64, 4);
  g.fillRect(30, 0, 4, 64);
  g.fillRect(0, 0, 64, 3);
  g.fillRect(0, 61, 64, 3);
  g.fillRect(0, 0, 3, 64);
  g.fillRect(61, 0, 3, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  return tex;
}

function finishTexture(c: HTMLCanvasElement, rx: number, ry: number): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(rx, ry);
  tex.magFilter = THREE.NearestFilter;
  return tex;
}
