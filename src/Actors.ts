import * as THREE from 'three';

/**
 * Atores humanos esculpidos (tools/gerar-modelos.mjs → HUMANOS): Davi, tio Osvaldo,
 * Davi criança e o frentista. Esqueleto igual pra todos, animado por código:
 * parado (respirando), andando, correndo e uma biblioteca de poses pras cenas.
 * Os pés ficam no chão sozinhos (marcadores no tornozelo corrigem a altura do quadril).
 */

interface HumanData {
  positions: number[];
  indices: number[];
  colors: number[];
  skinIndex: number[];
  skinWeight: number[];
  bones: { name: string; parent: string | null; pos: [number, number, number]; rot: [number, number, number] }[];
  meta: { height: number; shin: number; ankle: number; hipY: number };
}

type Euler3 = [number, number, number];
type Pose = Partial<Record<string, Euler3>> & { drop?: number };

/** Poses: rotação extra (rad) por osso, somada à pose de descanso. */
export const POSES: Record<string, Pose> = {
  neutro: {},
  sentado: { legL: [-1.5, 0, 0.05], legR: [-1.5, 0, -0.05], kneeL: [1.45, 0, 0], kneeR: [1.45, 0, 0], armL: [-0.45, 0, 0.1], armR: [-0.45, 0, -0.1], elbowL: [-0.5, 0, 0], elbowR: [-0.5, 0, 0], spine: [-0.05, 0, 0] },
  sentadoTV: { legL: [-1.4, 0, 0.12], legR: [-1.4, 0, -0.12], kneeL: [1.4, 0, 0], kneeR: [1.4, 0, 0], armL: [-0.3, 0, 0.3], armR: [-0.3, 0, -0.3], elbowL: [-0.9, 0, 0], elbowR: [-0.9, 0, 0], spine: [-0.2, 0, 0], head: [0.1, 0, 0] },
  escrevendo: { legL: [-1.5, 0, 0.05], legR: [-1.5, 0, -0.05], kneeL: [1.45, 0, 0], kneeR: [1.45, 0, 0], armR: [-0.95, 0.2, 0], elbowR: [-1.0, 0, 0], armL: [-0.8, -0.2, 0], elbowL: [-1.1, 0, 0], chest: [0.25, 0, 0], head: [0.4, 0, 0] },
  celular: { armL: [-0.55, 0.3, 0.15], elbowL: [-1.75, 0, 0], head: [0.3, 0, 0], chest: [0.05, 0, 0] },
  mirando: { armR: [-1.45, 0.15, 0], elbowR: [-0.1, 0, 0], armL: [-0.6, 0.35, 0.2], elbowL: [-1.6, 0, 0], head: [0.05, 0, 0] },
  pegando: { armR: [-1.15, 0, -0.05], elbowR: [-0.35, 0, 0], chest: [0.3, 0, 0], spine: [0.15, 0, 0], head: [0.3, 0, 0] },
  agachado: { legL: [-1.25, 0, 0.1], legR: [-0.2, 0, -0.08], kneeL: [1.3, 0, 0], kneeR: [1.9, 0, 0], chest: [0.35, 0, 0], armR: [-0.9, 0, 0], elbowR: [-0.5, 0, 0], head: [0.35, 0, 0] },
  encolhido: { chest: [0.35, 0, 0], armL: [-1.4, 0.3, -0.25], elbowL: [-2.1, 0, 0], armR: [-1.4, -0.3, 0.25], elbowR: [-2.1, 0, 0], head: [0.45, 0, 0] },
  braçoNoAlto: { armR: [-2.7, 0, -0.1], elbowR: [-0.5, 0, 0], armL: [-0.5, 0, 0.1], head: [-0.55, 0, 0], chest: [-0.1, 0, 0] },
  apontando: { armR: [-1.45, -0.2, 0], elbowR: [0, 0, 0], head: [0, -0.2, 0] },
  bracosCruzados: { armL: [-0.55, 0.5, 0.25], elbowL: [-1.9, 0, 0], armR: [-0.55, -0.5, -0.25], elbowR: [-1.9, 0, 0] },
  apoiadoBalcao: { armL: [-0.8, 0.2, 0.15], elbowL: [-0.6, 0, 0], armR: [-0.8, -0.2, -0.15], elbowR: [-0.6, 0, 0], chest: [0.3, 0, 0], spine: [0.1, 0, 0] },
  deitado: {}, // usado com o root girado
  abracando: { armL: [-1.2, 0.6, 0.2], elbowL: [-1.3, 0, 0], armR: [-1.2, -0.6, -0.2], elbowR: [-1.3, 0, 0], chest: [0.35, 0, 0], head: [0.35, 0, 0], legL: [-0.9, 0, 0], kneeL: [1.6, 0, 0], legR: [-0.2, 0, 0], kneeR: [1.5, 0, 0] },
  dirigindo: { legL: [-1.35, 0, 0.1], legR: [-1.35, 0, -0.1], kneeL: [1.1, 0, 0], kneeR: [1.1, 0, 0], armL: [-1.1, 0.25, 0.1], elbowL: [-0.7, 0, 0], armR: [-1.1, -0.25, -0.1], elbowR: [-0.7, 0, 0], spine: [-0.15, 0, 0] },
};

const BONES = ['hips', 'spine', 'chest', 'neck', 'head', 'armL', 'elbowL', 'armR', 'elbowR', 'legL', 'kneeL', 'legR', 'kneeR'];
const cache = new Map<string, Promise<HumanData>>();

function load(name: string): Promise<HumanData> {
  let p = cache.get(name);
  if (!p) {
    p = fetch(`/models/gerados/${name}.json`).then((r) => {
      if (!r.ok) throw new Error(`${name}: ${r.status}`);
      return r.json() as Promise<HumanData>;
    });
    cache.set(name, p);
  }
  return p;
}

export class HumanActor {
  readonly root = new THREE.Group();
  ready: Promise<void>;
  /** velocidade atual (m/s), pra escolher andar/correr */
  speed = 0;
  /** olhar pra um ponto do mundo (cabeça/pescoço viram até ~70°) */
  lookTarget: THREE.Vector3 | null = null;
  /** se true, a velocidade vem de fora (PlayerBody) em vez do walkTo */
  external = false;

  private bones = new Map<string, THREE.Bone>();
  private rest = new Map<string, THREE.Euler>();
  private cur: Record<string, Euler3> = {};
  private target: Pose = {};
  private poseBlend = 4;
  private phase = 0;
  private time = Math.random() * 10;
  private ankles: THREE.Object3D[] = [];
  private ankleRest = 0;
  private body = new THREE.Group();
  private path: THREE.Vector3[] = [];
  private pathSpeed = 1.3;
  private pathDone: (() => void) | null = null;
  private turnTo: number | null = null;
  private hand: Record<'L' | 'R', THREE.Object3D> = { L: new THREE.Object3D(), R: new THREE.Object3D() };

  constructor(readonly name: string, onReady?: (a: HumanActor) => void) {
    this.root.add(this.body);
    this.ready = load(name).then((d) => {
      this.build(d);
      onReady?.(this);
    }).catch((e) => console.warn('ator não carregou:', name, e));
  }

  private build(d: HumanData): void {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(d.positions, 3));
    geo.setAttribute('color', new THREE.Uint8BufferAttribute(d.colors, 3, true));
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(d.skinIndex, 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(d.skinWeight, 4));
    geo.setIndex(d.indices);
    geo.computeVertexNormals();
    for (const b of d.bones) {
      const bone = new THREE.Bone();
      bone.name = b.name;
      bone.position.fromArray(b.pos);
      bone.rotation.set(b.rot[0], b.rot[1], b.rot[2]);
      this.bones.set(b.name, bone);
      this.rest.set(b.name, bone.rotation.clone());
      this.cur[b.name] = [0, 0, 0];
    }
    for (const b of d.bones) if (b.parent) this.bones.get(b.parent)!.add(this.bones.get(b.name)!);
    const list = d.bones.map((b) => this.bones.get(b.name)!);
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
    const mesh = new THREE.SkinnedMesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.add(list[0]);
    mesh.updateMatrixWorld(true);
    mesh.bind(new THREE.Skeleton(list));
    this.body.add(mesh);
    // marcadores no tornozelo (pra manter o pé no chão) e na mão (pra segurar coisas)
    for (const n of ['kneeL', 'kneeR']) {
      const a = new THREE.Object3D();
      a.position.set(0, -d.meta.shin, 0);
      this.bones.get(n)?.add(a);
      this.ankles.push(a);
    }
    for (const side of ['L', 'R'] as const) {
      const S = d.meta.height / 1.76;
      this.hand[side].position.set(0, -0.25 * S - 0.07 * S, 0.01);
      this.bones.get('elbow' + side)?.add(this.hand[side]);
    }
    this.root.updateMatrixWorld(true);
    this.ankleRest = this.lowestAnkle();
  }

  /** Objeto preso na mão (celular, lanterna, fita...). */
  holdIn(side: 'L' | 'R', obj: THREE.Object3D | null): void {
    this.hand[side].clear();
    if (obj) this.hand[side].add(obj);
  }

  /** Muda de pose (blend suave). speed = rapidez da transição. */
  pose(name: keyof typeof POSES | Pose, speed = 4): void {
    this.target = typeof name === 'string' ? POSES[name] : name;
    this.poseBlend = speed;
  }

  /** Vira (suave) pra um ângulo y em rad. */
  face(yaw: number): void {
    this.turnTo = yaw;
  }

  faceTo(p: THREE.Vector3 | [number, number, number]): void {
    const x = Array.isArray(p) ? p[0] : p.x;
    const z = Array.isArray(p) ? p[2] : p.z;
    this.face(Math.atan2(x - this.root.position.x, z - this.root.position.z));
  }

  place(x: number, z: number, yaw = 0, y = 0): void {
    this.root.position.set(x, y, z);
    this.root.rotation.y = yaw;
    this.turnTo = null;
    this.path = [];
  }

  /** Anda por uma lista de pontos [x, z]; resolve quando chega. */
  walkTo(points: [number, number][], speed = 1.3): Promise<void> {
    this.path = points.map(([x, z]) => new THREE.Vector3(x, this.root.position.y, z));
    this.pathSpeed = speed;
    return new Promise((res) => { this.pathDone = res; });
  }

  update(dt: number): void {
    if (!this.bones.size) return;
    this.time += dt;
    // caminho
    if (!this.external) {
      if (this.path.length) {
        const p = this.root.position;
        const tgt = this.path[0];
        const dx = tgt.x - p.x, dz = tgt.z - p.z;
        const dist = Math.hypot(dx, dz);
        const step = this.pathSpeed * dt;
        if (dist <= step) {
          p.x = tgt.x; p.z = tgt.z;
          this.path.shift();
          if (!this.path.length) { this.pathDone?.(); this.pathDone = null; }
        } else {
          p.x += (dx / dist) * step;
          p.z += (dz / dist) * step;
          this.turnTo = Math.atan2(dx, dz);
        }
        this.speed += (this.pathSpeed - this.speed) * Math.min(1, dt * 6);
      } else {
        this.speed *= Math.max(0, 1 - dt * 8);
      }
    }
    if (this.turnTo !== null) {
      let d = this.turnTo - this.root.rotation.y;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.root.rotation.y += d * Math.min(1, dt * 6);
    }

    // ciclo de passada
    const s = this.speed;
    const moving = Math.min(1, s / 0.6);
    const run = Math.min(1, Math.max(0, (s - 2.2) / 1.5));
    this.phase += (dt * s * 4.2) / (1 + run * 0.2);
    const ph = this.phase;
    const amp = (0.42 + run * 0.25) * moving;
    const sw = Math.sin(ph);
    const anim: Record<string, Euler3> = {
      legL: [sw * amp, 0, 0],
      legR: [-sw * amp, 0, 0],
      kneeL: [Math.max(0, -Math.cos(ph)) * (0.75 + run * 0.6) * moving + 0.05, 0, 0],
      kneeR: [Math.max(0, Math.cos(ph)) * (0.75 + run * 0.6) * moving + 0.05, 0, 0],
      armL: [-sw * amp * 0.75, 0, 0],
      armR: [sw * amp * 0.75, 0, 0],
      elbowL: [-0.2 - run * 0.9 * moving, 0, 0],
      elbowR: [-0.2 - run * 0.9 * moving, 0, 0],
      spine: [0.05 * moving + run * 0.15, sw * 0.07 * moving, 0],
      chest: [Math.sin(this.time * 1.6) * 0.015 * (1 - moving), -sw * 0.05 * moving, 0], // respiração
      head: [Math.sin(this.time * 0.5) * 0.02, Math.sin(this.time * 0.31) * 0.05 * (1 - moving), 0],
    };
    // pose por cima (pose manda em braço/perna quando parado; andando, a perna é do ciclo)
    const k = Math.min(1, dt * this.poseBlend);
    for (const n of BONES) {
      const want = this.target[n];
      const c = this.cur[n];
      if (!c) continue;
      const w = want ?? [0, 0, 0];
      c[0] += (w[0] - c[0]) * k; c[1] += (w[1] - c[1]) * k; c[2] += (w[2] - c[2]) * k;
      const bone = this.bones.get(n)!;
      const r = this.rest.get(n)!;
      const a = anim[n] ?? [0, 0, 0];
      const legBone = n.startsWith('leg') || n.startsWith('knee');
      const pw = legBone ? 1 - moving : 1;
      bone.rotation.set(r.x + a[0] + c[0] * pw, r.y + a[1] + c[1] * pw, r.z + a[2] + c[2] * pw);
    }
    // olhar
    if (this.lookTarget) {
      const head = this.bones.get('head')!;
      const neck = this.bones.get('neck')!;
      const local = this.root.worldToLocal(this.lookTarget.clone());
      const hp = this.root.worldToLocal(head.getWorldPosition(new THREE.Vector3()));
      const yaw = THREE.MathUtils.clamp(Math.atan2(local.x - hp.x, local.z - hp.z), -1.2, 1.2);
      const pitch = THREE.MathUtils.clamp(-Math.atan2(local.y - hp.y, Math.hypot(local.x - hp.x, local.z - hp.z)), -0.6, 0.7);
      head.rotation.y += yaw * 0.6;
      neck.rotation.y += yaw * 0.4;
      head.rotation.x += pitch * 0.7;
    }
    // pés no chão: o tornozelo mais baixo volta pra altura de descanso
    this.body.position.y = 0;
    this.root.updateMatrixWorld(true);
    this.body.position.y = this.ankleRest - this.lowestAnkle();
  }

  private lowestAnkle(): number {
    let m = Infinity;
    const p = new THREE.Vector3();
    for (const a of this.ankles) {
      a.getWorldPosition(p);
      m = Math.min(m, this.root.worldToLocal(p).y);
    }
    return m === Infinity ? 0 : m;
  }
}

/** Celularzinho com a tela acesa (pra pôr na mão de um ator). */
export function phoneProp(): THREE.Object3D {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.15, 0.012), new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.4 }));
  const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.065, 0.13), new THREE.MeshBasicMaterial({ color: 0x9fb8a8 }));
  scr.position.z = 0.007;
  g.add(body, scr);
  g.rotation.x = -1.2;
  return g;
}

/** Lanterna (pro tio, nos flashbacks), com luz de verdade. */
export function flashlightProp(): THREE.Object3D {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.025, 0.2, 8), new THREE.MeshStandardMaterial({ color: 0x222222 }));
  body.rotation.x = Math.PI / 2;
  const light = new THREE.SpotLight(0xffe2b0, 14, 10, 0.5, 0.6, 1.3);
  light.position.z = 0.1;
  light.target.position.set(0, -0.3, 2);
  g.add(body, light, light.target);
  g.rotation.x = -1.5;
  return g;
}
