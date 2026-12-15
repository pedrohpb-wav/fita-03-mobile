import * as THREE from 'three';

/**
 * Modelos feitos no código (provisórios até você modelar os seus no Blender).
 * Todos olham pra +Z e têm a origem nos pés.
 */

/** Segmento de membro: cilindro que "pendura" pra baixo a partir da junta (origem no topo). */
function limb(rTop: number, rBot: number, len: number, mat: THREE.Material, seg = 8): THREE.Mesh {
  const geo = new THREE.CylinderGeometry(rTop, rBot, len, seg);
  geo.translate(0, -len / 2, 0);
  return new THREE.Mesh(geo, mat);
}

function ball(r: number, mat: THREE.Material, sx = 1, sy = 1, sz = 1): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), mat);
  m.scale.set(sx, sy, sz);
  return m;
}

function block(w: number, h: number, d: number, mat: THREE.Material): THREE.Mesh {
  return new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
}

// ============================================================================
//  MANEQUIM de loja antigo: articulado, cabeça lisa em forma de ovo
// ============================================================================

export type MannequinVariant = 'normal' | 'semBraco' | 'semCabeca' | 'alcancando' | 'bracosAbertos';

/**
 * Monta o corpo do manequim (cerca de 1,80m). `rng` dá a pose aleatória.
 * Retorna o grupo que vai dentro do `pivot` (o pivot gira nos pés quando ele cai).
 */
export function buildMannequin(mat: THREE.Material, variant: MannequinVariant, rng: () => number): THREE.Group {
  const g = new THREE.Group();
  const jointMat = mat;

  // Pernas
  for (const side of [-1, 1]) {
    const hip = new THREE.Group();
    hip.position.set(0.09 * side, 0.93, 0);
    hip.rotation.x = (rng() - 0.5) * 0.12;
    const thigh = limb(0.075, 0.055, 0.42, mat);
    const knee = new THREE.Group();
    knee.position.y = -0.42;
    knee.add(ball(0.055, jointMat));
    const shin = limb(0.052, 0.04, 0.42, mat);
    knee.add(shin);
    const foot = block(0.085, 0.06, 0.22, mat);
    foot.position.set(0, -0.48, 0.05);
    knee.add(foot);
    hip.add(thigh, knee);
    g.add(hip);
  }

  // Quadril e tronco (achatado na frente/trás)
  const hips = ball(0.17, mat, 1.15, 0.7, 0.75);
  hips.position.y = 0.95;
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.13, 0.5, 10), mat);
  torso.scale.z = 0.62;
  torso.position.y = 1.22;
  const chest = ball(0.17, mat, 1.05, 0.55, 0.62);
  chest.position.y = 1.44;
  g.add(hips, torso, chest);

  // Pescoço + cabeça (ovo liso, levemente inclinado)
  if (variant !== 'semCabeca') {
    const neck = limb(0.045, 0.05, 0.12, mat);
    neck.position.y = 1.6;
    const head = ball(0.105, mat, 0.85, 1.18, 0.95);
    head.position.set(0, 1.7, 0.01);
    head.rotation.z = (rng() - 0.5) * 0.4;
    head.rotation.x = (rng() - 0.5) * 0.3;
    g.add(neck, head);
  } else {
    const stump = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.03, 8), mat);
    stump.position.y = 1.55;
    g.add(stump);
  }

  // Braços
  for (const side of [-1, 1]) {
    if (variant === 'semBraco' && side === -1) {
      const cap = ball(0.06, jointMat);
      cap.position.set(0.19 * side, 1.43, 0);
      g.add(cap);
      continue;
    }
    const shoulder = new THREE.Group();
    shoulder.position.set(0.2 * side, 1.43, 0);
    shoulder.add(ball(0.06, jointMat));
    let swing = (0.08 + rng() * 0.2) * side; // afasta do corpo
    let forward = (rng() - 0.5) * 0.4;
    let bend = -rng() * 0.5;
    if (variant === 'alcancando') { forward = -1.35; swing = 0.08 * side; bend = -0.1; }
    if (variant === 'bracosAbertos') { swing = 1.2 * side; forward = -0.2; bend = -0.3; }
    shoulder.rotation.set(forward, 0, swing);
    const upper = limb(0.045, 0.04, 0.3, mat);
    const elbow = new THREE.Group();
    elbow.position.y = -0.3;
    elbow.rotation.x = bend;
    elbow.add(ball(0.04, jointMat));
    const fore = limb(0.038, 0.03, 0.27, mat);
    const hand = block(0.05, 0.11, 0.028, mat);
    hand.position.y = -0.3;
    elbow.add(fore, hand);
    shoulder.add(upper, elbow);
    g.add(shoulder);
  }

  return g;
}

// ============================================================================
//  O INQUILINO: alto (2,3m), magro demais, curvado, braços até abaixo do joelho
// ============================================================================

export interface EntityRig {
  root: THREE.Object3D;
  /** hips, legL, kneeL, legR, kneeR, torso, neck, head, armL, elbowL, armR, elbowR (os que existirem) */
  bones: Record<string, THREE.Object3D>;
  rest: Record<string, THREE.Euler>;
  restPos: Record<string, THREE.Vector3>;
  phase: number;
  walk: number;
  /** 0..1: o quanto está andando de quatro (apoiando as mãos no chão) */
  sup: number;
  supWant: number;
  supT: number;
  /** Marcadores nos tornozelos (pra manter o pé de apoio no chão) */
  ankles?: THREE.Object3D[];
  ankleRest?: number;
}

const _ank = new THREE.Vector3();
function lowestAnkle(rig: EntityRig): number {
  rig.root.updateWorldMatrix(true, true);
  let y = Infinity;
  for (const a of rig.ankles!) y = Math.min(y, rig.root.worldToLocal(a.getWorldPosition(_ank)).y);
  return y;
}

function makeRig(root: THREE.Object3D, bones: Record<string, THREE.Object3D>): EntityRig {
  const rest: Record<string, THREE.Euler> = {};
  const restPos: Record<string, THREE.Vector3> = {};
  for (const [n, b] of Object.entries(bones)) {
    rest[n] = b.rotation.clone();
    restPos[n] = b.position.clone();
  }
  return { root, bones, rest, restPos, phase: 0, walk: 0, sup: 0, supWant: 0, supT: 4 };
}

export function buildEntity(): EntityRig {
  const black = new THREE.MeshStandardMaterial({ color: 0x020202, roughness: 1 });
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const root = new THREE.Group();

  // Pernas compridas, joelho levemente dobrado
  for (const side of [-1, 1]) {
    const hip = new THREE.Group();
    hip.position.set(0.07 * side, 1.12, 0);
    hip.rotation.x = -0.12;
    hip.add(limb(0.045, 0.03, 0.58, black, 6));
    const knee = new THREE.Group();
    knee.position.y = -0.58;
    knee.rotation.x = 0.2;
    knee.add(limb(0.03, 0.022, 0.55, black, 6));
    const foot = block(0.05, 0.03, 0.2, black);
    foot.position.set(0, -0.56, 0.06);
    knee.add(foot);
    hip.add(knee);
    root.add(hip);
  }

  // Bacia
  const pelvis = ball(0.1, black, 1.2, 0.6, 0.7);
  pelvis.position.y = 1.14;
  root.add(pelvis);

  // Tronco curvado pra frente
  const torso = new THREE.Group();
  torso.position.y = 1.16;
  torso.rotation.x = 0.32;
  const spine = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.07, 0.62, 7), black);
  spine.scale.z = 0.55;
  spine.position.y = 0.31;
  torso.add(spine);
  // costelas marcando
  for (let i = 0; i < 4; i++) {
    const rib = new THREE.Mesh(new THREE.TorusGeometry(0.1 - i * 0.008, 0.008, 4, 10, Math.PI), black);
    rib.rotation.y = Math.PI / 2;
    rib.rotation.z = Math.PI / 2;
    rib.scale.set(1, 1, 0.6);
    rib.position.set(0, 0.36 + i * 0.06, 0.0);
    torso.add(rib);
  }
  root.add(torso);

  // Pescoço comprido e cabeça torta
  const neck = new THREE.Group();
  neck.position.y = 0.62;
  neck.rotation.x = 0.35;
  const neckMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.26, 6), black);
  neckMesh.position.y = 0.13;
  neck.add(neckMesh);
  torso.add(neck);

  const head = new THREE.Group();
  head.position.y = 0.28;
  head.rotation.z = 0.45; // a inclinação que dá aflição
  head.rotation.x = -0.55; // compensa a curvatura pra encarar a câmera
  const skull = ball(0.1, black, 0.85, 1.45, 0.95);
  skull.position.y = 0.1;
  const jaw = ball(0.06, black, 1, 1.4, 0.9);
  jaw.position.set(0, -0.02, 0.025);
  head.add(skull, jaw);
  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.PlaneGeometry(0.035, 0.02), eyeMat);
    eye.position.set(0.035 * side, 0.13, 0.092);
    eye.rotation.z = -0.15 * side;
    head.add(eye);
  }
  neck.add(head);

  // Braços longos demais, dedos finos
  const arms: THREE.Group[] = [];
  for (const side of [-1, 1]) {
    const shoulder = new THREE.Group();
    shoulder.position.set(0.15 * side, 0.58, 0);
    shoulder.rotation.set(-0.3, 0, 0.12 * side); // compensa o tronco curvado: braço pende reto
    shoulder.add(ball(0.04, black));
    shoulder.add(limb(0.032, 0.025, 0.55, black, 6));
    const elbow = new THREE.Group();
    elbow.position.y = -0.55;
    elbow.rotation.x = -0.15;
    elbow.add(limb(0.025, 0.018, 0.55, black, 6));
    const hand = new THREE.Group();
    hand.position.y = -0.55;
    hand.add(block(0.06, 0.08, 0.02, black));
    for (let f = 0; f < 4; f++) {
      const finger = limb(0.006, 0.004, 0.16 + (f === 1 || f === 2 ? 0.03 : 0), black, 4);
      finger.position.set(-0.022 + f * 0.015, -0.04, 0);
      finger.rotation.z = (f - 1.5) * 0.06;
      hand.add(finger);
    }
    elbow.add(hand);
    shoulder.add(elbow);
    torso.add(shoulder);
    arms.push(shoulder);
  }

  return makeRig(root, { head, armL: arms[0], armR: arms[1], torso });
}

/**
 * Ângulos dos braços quando ele anda de quatro (calculados na simulação pra mão
 * pousar no chão): [ombro na frente, cotovelo na frente, ombro atrás, cotovelo atrás].
 */
const SUPPORT_ARM: Record<'L' | 'R', [number, number, number, number]> = {
  L: [0.3, -0.64, 0.46, -0.02],
  R: [0.36, -0.64, 0.64, -0.26],
};
const SUPPORT_TORSO = 0.14; // abaixa o tronco quando apoia as mãos

/**
 * Anima o Inquilino (bicho pesado):
 * - parado: respira fundo, cabeça vasculha, peso troca de perna;
 * - andando: passo lento e pesado, tronco balança de lado, braços pendulam;
 * - de vez em quando anda DE QUATRO: as mãos pousam no chão alternando com as pernas;
 * - congelado (câmera olhando): nada atualiza, ele trava no meio do movimento.
 */
export function animateEntity(rig: EntityRig, dt: number, time: number, speed: number, frozen: boolean, twitch: number): void {
  if (frozen) return;
  const target = Math.min(speed / 1.0, 1);
  rig.walk += (target - rig.walk) * (1 - Math.exp(-5 * dt));
  const w = rig.walk;

  // decide quando apoiar as mãos (só se for o modelo esculpido, que tem pernas)
  const canSupport = !!rig.ankles;
  rig.supT -= dt;
  if (rig.supT <= 0) {
    rig.supWant = rig.supWant ? 0 : 1;
    rig.supT = rig.supWant ? 2.5 + Math.random() * 3 : 2 + Math.random() * 5;
  }
  const supTarget = canSupport ? rig.supWant * w : 0;
  rig.sup += (supTarget - rig.sup) * (1 - Math.exp(-3 * dt));
  const sup = rig.sup;

  const limp = 1 + 0.25 * Math.sin(rig.phase);
  rig.phase += dt * speed * 4.2 * limp;
  const p = rig.phase;
  const s = Math.sin(p);
  const c = Math.cos(p);
  const idle = 1 - w;
  const breath = Math.sin(time * 0.8);
  const shift = Math.sin(time * 0.23); // troca de peso devagar quando parado
  const B = rig.bones;
  const set = (n: string, dx = 0, dy = 0, dz = 0) => {
    const b = B[n];
    const r = rig.rest[n];
    if (b && r) b.rotation.set(r.x + dx, r.y + dy, r.z + dz);
  };

  // pernas: passo pesado (joelho dobra quando a perna volta pra frente)
  set('legL', w * 0.3 * s + idle * 0.04 * shift);
  set('legR', -w * 0.3 * s - idle * 0.04 * shift);
  set('kneeL', w * 0.6 * Math.max(0, -c));
  set('kneeR', w * 0.6 * Math.max(0, c));

  // tronco: respiração pesada parado, balanço lateral andando, abaixa quando apoia
  set('torso',
    sup * SUPPORT_TORSO + w * 0.04 * Math.abs(s) + idle * 0.035 * breath,
    w * 0.06 * s,
    w * 0.07 * s + idle * 0.03 * shift);
  set('neck', idle * 0.03 * Math.sin(time * 0.6) - w * 0.04 * c);
  set('head', -sup * SUPPORT_TORSO, idle * 0.25 * Math.sin(time * 0.37) * Math.sin(time * 0.13), twitch - w * 0.05 * s);

  // braços: soltos pendulam (lado oposto da perna); de quatro, pousam e levantam
  for (const [n, pa, sign] of [['L', p + Math.PI, -1], ['R', p, 1]] as const) {
    const free = sign * w * 0.22 * s + idle * 0.03 * Math.sin(time * 0.9 + (n === 'L' ? 0 : 1.7));
    const [fa, fe, ba, be] = SUPPORT_ARM[n];
    const u = (Math.sin(pa) + 1) / 2;
    const stance = Math.cos(pa) > 0;
    const lift = stance ? 0 : Math.sin(Math.PI * u);
    const A = fa + (ba - fa) * u - 0.18 * lift;
    const E = fe + (be - fe) * u - 0.55 * lift;
    set('arm' + n, (1 - sup) * free + sup * A);
    set('elbow' + n, sup * E);
  }

  // quadril: sobe/desce pro pé de apoio ficar no chão
  const hips = B.hips;
  const hp = rig.restPos.hips;
  if (hips && hp) {
    hips.position.set(hp.x + w * 0.04 * s, hp.y, hp.z);
    if (rig.ankles && rig.ankleRest !== undefined) hips.position.y += rig.ankleRest - lowestAnkle(rig);
    hips.position.y += idle * 0.008 * breath;
  }
}

// ============================================================================
//  MODELOS ESCULPIDOS (gerados por tools/gerar-modelos.mjs)
// ============================================================================

interface BakedData {
  positions: number[];
  indices: number[];
  uvs?: number[];
  /** cor por vértice (0-255), com a sombra das dobras já assada */
  colors?: number[];
  skinIndex?: number[];
  skinWeight?: number[];
  bones?: { name: string; parent: string | null; pos: [number, number, number]; rot: [number, number, number] }[];
  meta?: { shin?: number; foreArm?: number; eyes?: [number, number, number][] };
}

export async function loadBaked(name: string): Promise<BakedData> {
  const res = await fetch(`/models/gerados/${name}.json`);
  if (!res.ok) throw new Error(`${name}: ${res.status}`);
  return res.json();
}

function bakedGeometry(d: BakedData): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(d.positions, 3));
  if (d.uvs) geo.setAttribute('uv', new THREE.Float32BufferAttribute(d.uvs, 2));
  if (d.colors) geo.setAttribute('color', new THREE.Uint8BufferAttribute(d.colors, 3, true));
  geo.setIndex(d.indices);
  geo.computeVertexNormals();
  return geo;
}

export function bakedMannequinGeometry(d: BakedData): THREE.BufferGeometry {
  return bakedGeometry(d);
}

/** Inquilino esculpido, com esqueleto (quadril, tronco, pescoço, cabeça, braços). */
export function bakedEntity(d: BakedData): EntityRig {
  const geo = bakedGeometry(d);
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(d.skinIndex!, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(d.skinWeight!, 4));

  const bones = new Map<string, THREE.Bone>();
  for (const b of d.bones!) {
    const bone = new THREE.Bone();
    bone.name = b.name;
    bone.position.fromArray(b.pos);
    bone.rotation.set(b.rot[0], b.rot[1], b.rot[2]);
    bones.set(b.name, bone);
  }
  for (const b of d.bones!) if (b.parent) bones.get(b.parent)!.add(bones.get(b.name)!);
  const list = d.bones!.map((b) => bones.get(b.name)!);

  // pele quase preta, mas úmida: o brilho é o que deixa ver boca, costelas e espinhos no infravermelho
  const mat = new THREE.MeshStandardMaterial({ color: 0x241e18, roughness: 0.48, metalness: 0.15, vertexColors: !!d.colors });
  const mesh = new THREE.SkinnedMesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.add(list[0]);
  mesh.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(list));

  // olhos dentro das órbitas
  const head = bones.get('head')!;
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const eyes = d.meta?.eyes ?? [[-0.038, 0.13, 0.08], [0.038, 0.13, 0.08]];
  for (const [x, y, z] of eyes) {
    const eye = new THREE.Mesh(new THREE.PlaneGeometry(0.034, 0.018), eyeMat);
    eye.position.set(x, y, z);
    eye.rotation.z = -0.15 * Math.sign(x);
    head.add(eye);
  }

  const root = new THREE.Group();
  root.add(mesh);
  const rig = makeRig(root, Object.fromEntries(bones));
  rig.ankles = ['kneeL', 'kneeR'].filter((n) => bones.has(n)).map((n) => {
    const a = new THREE.Object3D();
    a.position.set(0, -(d.meta?.shin ?? 0.55), 0);
    bones.get(n)!.add(a);
    return a;
  });
  if (rig.ankles.length) rig.ankleRest = lowestAnkle(rig);
  return rig;
}
