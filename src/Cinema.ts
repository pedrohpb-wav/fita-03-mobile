import * as THREE from 'three';

export type Vec = [number, number, number];
const v = (a: Vec) => new THREE.Vector3(a[0], a[1], a[2]);

const EASE = {
  linear: (t: number) => t,
  inOut: (t: number) => t * t * (3 - 2 * t),
  out: (t: number) => 1 - Math.pow(1 - t, 3),
  in: (t: number) => t * t * t,
};
export type Ease = keyof typeof EASE;

interface Shot {
  p0: THREE.Vector3; p1: THREE.Vector3;
  l0: THREE.Vector3; l1: THREE.Vector3;
  f0: number; f1: number;
  dur: number; t: number;
  ease: Ease;
  shake: number;
  roll: number;
  follow?: { obj: THREE.Object3D; offset: THREE.Vector3; look: THREE.Vector3; local: boolean };
  fixed?: THREE.Vector3;
}

export interface ShotOpts {
  fov?: number;
  fovTo?: number;
  ease?: Ease;
  /** câmera na mão: 0 = tripé, 1 = nervoso */
  shake?: number;
  /** inclinação holandesa (rad) */
  roll?: number;
}

/**
 * Câmera de cinema das cutscenes. Cada plano é um corte (cut) ou um movimento
 * (move: dolly/travelling/pan, com zoom opcional). Também segue um ator (follow).
 * Só vê a camada do mundo: atores das cutscenes ficam na camada 0.
 */
export class Cinema {
  readonly camera = new THREE.PerspectiveCamera(36, 16 / 9, 0.05, 140);
  /**
   * Luz de preenchimento "da equipe de filmagem", presa na câmera: sem ela, plano de
   * cinema em cômodo apagado virava tela preta. Só acende durante as cenas.
   */
  readonly fill = new THREE.PointLight(0xffe2c4, 0, 7, 1.4);

  constructor() {
    this.fill.position.set(0.35, 0.25, 0.2);
    this.camera.add(this.fill);
  }

  setFill(intensity: number): void {
    this.fill.intensity = intensity;
  }
  private shot: Shot | null = null;
  private time = 0;

  cut(pos: Vec, look: Vec, opts: ShotOpts = {}): void {
    this.move(pos, pos, look, look, 1e6, opts);
  }

  /** Movimento de câmera em `dur` segundos (dolly, travelling, pan, push-in...). */
  move(from: Vec, to: Vec, lookFrom: Vec, lookTo: Vec, dur: number, opts: ShotOpts = {}): void {
    const f = opts.fov ?? 36;
    this.shot = {
      p0: v(from), p1: v(to), l0: v(lookFrom), l1: v(lookTo),
      f0: f, f1: opts.fovTo ?? f, dur, t: 0,
      ease: opts.ease ?? 'inOut', shake: opts.shake ?? 0.15, roll: opts.roll ?? 0,
    };
    this.update(0);
  }

  /** Acompanha um ator. offset/look em coordenadas locais do ator se local=true. */
  follow(obj: THREE.Object3D, offset: Vec, look: Vec, opts: ShotOpts & { local?: boolean } = {}): void {
    this.move([0, 0, 0], [0, 0, 0], [0, 0, 1], [0, 0, 1], 1e6, opts);
    this.shot!.follow = { obj, offset: v(offset), look: v(look), local: opts.local ?? true };
    this.update(0);
  }

  /** Câmera parada num ponto, virando pra acompanhar um objeto (panorâmica). */
  watch(pos: Vec, obj: THREE.Object3D, lookOffset: Vec = [0, 1, 0], opts: ShotOpts = {}): void {
    this.move(pos, pos, pos, pos, 1e6, opts);
    this.shot!.follow = { obj, offset: v([0, 0, 0]), look: v(lookOffset), local: false };
    this.shot!.fixed = v(pos);
    this.update(0);
  }

  update(dt: number): void {
    const s = this.shot;
    if (!s) return;
    this.time += dt;
    s.t = Math.min(s.dur, s.t + dt);
    const k = EASE[s.ease](s.dur > 1e5 ? 0 : s.t / s.dur);
    const cam = this.camera;
    if (s.follow) {
      const { obj, offset, look, local } = s.follow;
      obj.updateMatrixWorld();
      const p = local ? obj.localToWorld(offset.clone()) : obj.position.clone().add(offset);
      const l = local ? obj.localToWorld(look.clone()) : obj.position.clone().add(look);
      if (s.fixed) cam.position.copy(s.fixed);
      else if (local) cam.position.copy(p); // presa no objeto (dentro do carro, ombro do ator)
      else cam.position.lerp(p, dt > 0 ? 1 - Math.exp(-dt * 4) : 1);
      cam.lookAt(l);
    } else {
      cam.position.lerpVectors(s.p0, s.p1, k);
      cam.lookAt(new THREE.Vector3().lerpVectors(s.l0, s.l1, k));
    }
    // câmera na mão: respiração + tremidinha
    const t = this.time;
    const a = s.shake * 0.006;
    cam.rotation.x += (Math.sin(t * 1.3) + Math.sin(t * 3.7) * 0.4) * a;
    cam.rotation.y += (Math.sin(t * 0.9 + 1) + Math.sin(t * 2.9) * 0.4) * a;
    cam.rotation.z += s.roll + Math.sin(t * 0.7) * a * 0.6;
    const fov = s.f0 + (s.f1 - s.f0) * k;
    if (cam.fov !== fov) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
  }
}
