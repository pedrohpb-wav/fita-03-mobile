import * as THREE from 'three';
import { CONFIG } from './config';
import type { Input } from './Input';
import { settings } from './Settings';

const _wish = new THREE.Vector3();
const _right = new THREE.Vector3();

/** Controle em primeira pessoa: mouse olha, WASD anda, colisão simples com caixas. */
export class Player {
  /** Posição dos pés. */
  readonly position = new THREE.Vector3();
  readonly velocity = new THREE.Vector3();
  yaw = 0;
  pitch = 0;
  speed = 0;
  bobPhase = 0;
  aiming = false;
  onStep?: () => void;
  /** Fôlego 0..1 (correr gasta). */
  stamina = 1;
  private exhausted = false;
  private restT = 0;
  /** 0 = descansado, 1 = sem fôlego (pra respiração ofegante). */
  get exhaustion(): number { return this.exhausted ? 1 : Math.max(0, 1 - this.stamina) * 0.7; }

  private recoilPitch = 0;
  private lastStep = 0;

  constructor(
    private camera: THREE.PerspectiveCamera,
    private input: Input,
    private colliders: THREE.Box3[],
  ) {
    camera.rotation.order = 'YXZ';
  }

  spawn(pos: THREE.Vector3, yaw: number): void {
    this.position.copy(pos);
    this.yaw = yaw;
    this.pitch = 0;
  }

  addRecoil(amount: number): void {
    this.recoilPitch += amount;
    this.yaw += (Math.random() - 0.5) * amount * 0.5;
  }

  update(dt: number): void {
    const inp = this.input;

    // Olhar
    const sens = CONFIG.mouseSensitivity * settings.sensitivity * (this.aiming ? CONFIG.aimSensitivityMul : 1);
    this.yaw -= inp.mouseDX * sens;
    this.pitch -= inp.mouseDY * sens;
    this.pitch = THREE.MathUtils.clamp(this.pitch, -1.45, 1.45);

    // Andar
    let fwd = 0;
    let side = 0;
    if (inp.isDown('KeyW')) fwd += 1;
    if (inp.isDown('KeyS')) fwd -= 1;
    if (inp.isDown('KeyD')) side += 1;
    if (inp.isDown('KeyA')) side -= 1;

    const wantRun = (inp.isDown('ShiftLeft') || inp.isDown('ShiftRight')) && fwd > 0 && !this.aiming;
    const running = wantRun && !this.exhausted;
    if (running && this.speed > 1) {
      this.stamina = Math.max(0, this.stamina - dt / CONFIG.stamina);
      this.restT = 0.8;
      if (this.stamina <= 0) this.exhausted = true;
    } else {
      this.restT -= dt;
      if (this.restT <= 0) this.stamina = Math.min(1, this.stamina + dt * 0.14);
      if (this.exhausted && this.stamina > 0.35) this.exhausted = false;
    }
    const maxSpeed = this.aiming ? CONFIG.aimSpeed : running ? CONFIG.runSpeed : CONFIG.walkSpeed;

    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    _wish.set(-sin * fwd + cos * side, 0, -cos * fwd - sin * side);
    if (_wish.lengthSq() > 0) _wish.normalize().multiplyScalar(maxSpeed);

    const accel = _wish.lengthSq() > 0 ? 10 : 12;
    this.velocity.lerp(_wish, 1 - Math.exp(-accel * dt));

    // Move um eixo de cada vez pra deslizar nas paredes
    this.position.x += this.velocity.x * dt;
    this.resolveCollisions();
    this.position.z += this.velocity.z * dt;
    this.resolveCollisions();

    this.speed = Math.hypot(this.velocity.x, this.velocity.z);

    // Balanço da cabeça + passos
    this.bobPhase += dt * this.speed * 2.4;
    const step = Math.floor(this.bobPhase / Math.PI);
    if (step !== this.lastStep && this.speed > 0.5) this.onStep?.();
    this.lastStep = step;

    const bobAmt = Math.min(this.speed / CONFIG.walkSpeed, 1.5) * (this.aiming ? 0.3 : 1);
    const bobX = Math.cos(this.bobPhase) * 0.018 * bobAmt;
    const bobY = -Math.abs(Math.sin(this.bobPhase)) * 0.035 * bobAmt;

    // Coice volta sozinho
    this.recoilPitch *= Math.exp(-9 * dt);

    _right.set(cos, 0, -sin);
    this.camera.position
      .set(this.position.x, this.position.y + CONFIG.eyeHeight + bobY, this.position.z)
      .addScaledVector(_right, bobX);
    this.camera.rotation.set(this.pitch + this.recoilPitch, this.yaw, bobX * 0.4, 'YXZ');
  }

  /** Círculo (jogador) contra caixas alinhadas aos eixos, no plano XZ. */
  private resolveCollisions(): void {
    const r = CONFIG.playerRadius;
    const p = this.position;
    for (let iter = 0; iter < 2; iter++) {
      for (const b of this.colliders) {
        if (b.max.y < 0.25 || b.min.y > 1.8) continue; // obstáculo fora da altura do corpo
        const cx = THREE.MathUtils.clamp(p.x, b.min.x, b.max.x);
        const cz = THREE.MathUtils.clamp(p.z, b.min.z, b.max.z);
        const dx = p.x - cx;
        const dz = p.z - cz;
        const d2 = dx * dx + dz * dz;
        if (d2 >= r * r) continue;
        if (d2 > 1e-8) {
          const d = Math.sqrt(d2);
          p.x += (dx / d) * (r - d);
          p.z += (dz / d) * (r - d);
        } else {
          // centro dentro da caixa: empurra pelo lado mais próximo
          const pushes = [b.max.x + r - p.x, b.min.x - r - p.x, b.max.z + r - p.z, b.min.z - r - p.z];
          let best = 0;
          for (let i = 1; i < 4; i++) if (Math.abs(pushes[i]) < Math.abs(pushes[best])) best = i;
          if (best < 2) p.x += pushes[best];
          else p.z += pushes[best];
        }
      }
    }
  }
}
