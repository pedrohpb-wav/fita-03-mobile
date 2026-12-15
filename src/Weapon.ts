import * as THREE from 'three';
import { revolverModel, REVOLVER_MUZZLE } from './Revolver';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CONFIG } from './config';
import { LAYERS, setLayer } from './layers';
import type { Input } from './Input';
import type { Player } from './Player';
import type { AudioFx } from './AudioFx';
import type { Hud } from './Hud';

export interface ShootWorld {
  scene: THREE.Scene;
  /** Tudo que a bala pode acertar. Objetos com userData.damage(n, ponto) levam dano. */
  shootables: THREE.Object3D[];
  /** Alvos especiais (ex: a entidade invisível). Retorna true se a bala parou nele. */
  specialHit?: (ray: THREE.Ray, maxDist: number) => boolean;
}

type DamageFn = (amount: number, point: THREE.Vector3) => void;

// Poses no espaço da câmera (x direita, y cima, -z frente)
const HIP_POS = new THREE.Vector3(0.16, -0.15, -0.32);
const AIM_POS = new THREE.Vector3(0, -0.036, -0.25);
const MAX_DECALS = 40;

const _pos = new THREE.Vector3();
const _normal = new THREE.Vector3();
const _ndc = new THREE.Vector2();

interface Particle { mesh: THREE.Mesh; vel: THREE.Vector3; life: number; }

export class Weapon {
  readonly root = new THREE.Group();
  mag = CONFIG.magSize;
  reserve = CONFIG.reserveAmmo;
  aiming = false;
  reloading = false;

  private model = new THREE.Group();
  private muzzle = new THREE.Object3D();
  private flash: THREE.Mesh;
  private flashLight: THREE.PointLight;
  private flashT = 0;
  private cooldown = 0;
  private reloadT = 0;
  private kick = 0;
  private aimBlend = 0;
  private sway = new THREE.Vector2();
  private raycaster = new THREE.Raycaster();
  private decals: THREE.Mesh[] = [];
  private particles: Particle[] = [];

  private decalGeo = new THREE.PlaneGeometry(0.05, 0.05);
  private decalMat = new THREE.MeshBasicMaterial({
    map: makeHoleTexture(), transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -4,
  });
  private dustGeo = new THREE.BoxGeometry(0.012, 0.012, 0.012);
  private dustMat = new THREE.MeshBasicMaterial({ color: 0x8a8378 });

  constructor(
    private camera: THREE.PerspectiveCamera,
    private world: ShootWorld,
    private input: Input,
    private player: Player,
    private audio: AudioFx,
    private hud: Hud,
  ) {
    this.buildPlaceholder();
    this.root.add(this.model);
    this.model.add(this.muzzle);

    // Clarão do cano
    this.flash = new THREE.Mesh(
      new THREE.PlaneGeometry(0.14, 0.14),
      new THREE.MeshBasicMaterial({
        map: makeFlashTexture(), transparent: true, depthWrite: false,
        blending: THREE.AdditiveBlending, color: 0xffd08a,
      }),
    );
    this.flash.visible = false;
    this.muzzle.add(this.flash);

    this.flashLight = new THREE.PointLight(0xffb060, 0, 8, 2);
    this.muzzle.add(this.flashLight);

    camera.add(this.root);
    this.root.position.copy(HIP_POS);
    setLayer(this.root, LAYERS.VIEWMODEL);

    this.raycaster.far = 60;
    this.raycaster.layers.set(LAYERS.WORLD);

    if (CONFIG.pistolModel) this.loadModel(CONFIG.pistolModel);
    else {
      revolverModel((g) => {
        this.model.clear();
        g.scale.setScalar(0.92);
        this.model.add(g, this.muzzle);
        this.muzzle.position.copy(REVOLVER_MUZZLE).multiplyScalar(0.92);
        setLayer(this.root, LAYERS.VIEWMODEL);
      });
    }
    this.hud.setAmmo(this.mag, this.reserve);
  }

  /** A pistola provisória: literalmente dois retângulos. */
  private buildPlaceholder(): void {
    const mat = new THREE.MeshStandardMaterial({
      color: 0x2c2c2e, roughness: 0.45, metalness: 0.6, emissive: 0x0b0b0c,
    });
    const slide = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.04, 0.19), mat);
    slide.position.set(0, 0, -0.07);
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.1, 0.042), mat);
    grip.position.set(0, -0.06, 0.0);
    grip.rotation.x = -0.25;
    this.model.add(slide, grip);
    this.muzzle.position.set(0, 0.004, -0.175);
  }

  /** Troca os retângulos pelo seu modelo .glb. */
  private async loadModel(url: string): Promise<void> {
    try {
      const gltf = await new GLTFLoader().loadAsync(url);
      const mesh = gltf.scene;
      mesh.scale.setScalar(CONFIG.pistolScale);
      const muzzleNode = mesh.getObjectByName('Muzzle');
      this.model.clear();
      this.model.add(mesh, this.muzzle);
      if (muzzleNode) {
        mesh.updateMatrixWorld(true);
        this.muzzle.position.copy(muzzleNode.getWorldPosition(new THREE.Vector3()));
        this.model.worldToLocal(this.muzzle.position);
      }
      setLayer(this.root, LAYERS.VIEWMODEL);
    } catch (err) {
      console.warn('[Weapon] não consegui carregar', url, err);
    }
  }

  update(dt: number): void {
    const inp = this.input;

    this.aiming = inp.mouseDown(2) && !this.reloading;
    this.player.aiming = this.aiming;
    this.hud.setAiming(this.aiming);

    this.cooldown = Math.max(0, this.cooldown - dt);
    if (inp.mouseClicked(0)) this.shoot();
    if (inp.wasPressed('KeyR')) this.startReload();

    // Recarga
    let reloadAnim = 0;
    if (this.reloading) {
      this.reloadT += dt;
      const k = this.reloadT / CONFIG.reloadTime;
      reloadAnim = Math.sin(Math.min(k, 1) * Math.PI);
      if (k >= 1) this.finishReload();
    }

    // Animação da arma
    this.aimBlend = THREE.MathUtils.damp(this.aimBlend, this.aiming ? 1 : 0, 14, dt);
    this.kick *= Math.exp(-16 * dt);

    const swayTarget = this.aiming ? 0.2 : 1;
    this.sway.x = THREE.MathUtils.damp(this.sway.x, THREE.MathUtils.clamp(-inp.mouseDX * 0.0004, -0.03, 0.03) * swayTarget, 10, dt);
    this.sway.y = THREE.MathUtils.damp(this.sway.y, THREE.MathUtils.clamp(inp.mouseDY * 0.0004, -0.03, 0.03) * swayTarget, 10, dt);

    const bob = Math.min(this.player.speed / CONFIG.walkSpeed, 1.5) * (1 - this.aimBlend * 0.85);
    const ph = this.player.bobPhase;

    _pos.lerpVectors(HIP_POS, AIM_POS, this.aimBlend);
    _pos.x += Math.cos(ph) * 0.012 * bob + this.sway.x;
    _pos.y += -Math.abs(Math.sin(ph)) * 0.012 * bob + this.sway.y - reloadAnim * 0.07;
    _pos.z += this.kick * 0.06;
    this.root.position.copy(_pos);
    this.root.rotation.set(
      this.kick * 0.28 - reloadAnim * 0.5,
      this.sway.x * 2,
      reloadAnim * 0.7 + this.sway.x * 3,
    );

    // Zoom ao mirar
    const fov = THREE.MathUtils.lerp(CONFIG.fov, CONFIG.aimFov, this.aimBlend);
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }

    // Clarão
    this.flashT = Math.max(0, this.flashT - dt);
    this.flash.visible = this.flashT > 0;
    this.flashLight.intensity = (this.flashT / 0.06) * 40;

    this.updateParticles(dt);
  }

  private shoot(): void {
    if (this.reloading || this.cooldown > 0) return;
    if (this.mag <= 0) {
      this.audio.click(0.8);
      this.cooldown = 0.25;
      this.hud.setStatus(this.reserve > 0 ? '[R] RECARREGAR' : 'SEM MUNIÇÃO');
      return;
    }

    this.mag--;
    this.cooldown = CONFIG.fireInterval;
    this.kick = 1;
    this.flashT = 0.06;
    this.flash.rotation.z = Math.random() * Math.PI;
    this.audio.shot();
    this.player.addRecoil(CONFIG.recoil * (this.aiming ? 0.6 : 1));
    this.hud.setAmmo(this.mag, this.reserve);

    // Raycast saindo do centro da tela (com espalhamento se não estiver mirando)
    const spread = this.aiming ? 0.003 : 0.02 + this.player.speed * 0.012;
    _ndc.set((Math.random() - 0.5) * spread * 2, (Math.random() - 0.5) * spread * 2);
    this.camera.updateMatrixWorld();
    this.raycaster.setFromCamera(_ndc, this.camera);
    const hit = this.raycaster.intersectObjects(this.world.shootables, true)[0];
    const maxDist = hit ? hit.distance : this.raycaster.far;
    if (this.world.specialHit?.(this.raycaster.ray, maxDist)) {
      this.hud.hit();
      return;
    }
    if (hit) this.impact(hit);
  }

  private impact(hit: THREE.Intersection): void {
    if (hit.face) {
      _normal.copy(hit.face.normal).transformDirection(hit.object.matrixWorld);
    } else {
      _normal.copy(this.raycaster.ray.direction).negate();
    }

    // Buraco de bala grudado no objeto atingido
    const decal = new THREE.Mesh(this.decalGeo, this.decalMat);
    decal.position.copy(hit.point).addScaledVector(_normal, 0.002);
    decal.lookAt(_pos.copy(hit.point).add(_normal));
    decal.rotateZ(Math.random() * Math.PI * 2);
    decal.raycast = () => {}; // bala não acerta o próprio buraco
    this.world.scene.add(decal);
    hit.object.attach(decal);
    this.decals.push(decal);
    if (this.decals.length > MAX_DECALS) {
      const old = this.decals.shift();
      old?.removeFromParent();
    }

    // Poeirinha
    for (let i = 0; i < 6; i++) {
      const p = new THREE.Mesh(this.dustGeo, this.dustMat);
      p.position.copy(hit.point);
      const vel = _normal.clone().multiplyScalar(1 + Math.random() * 1.5)
        .add(new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.8, Math.random() - 0.5));
      this.world.scene.add(p);
      this.particles.push({ mesh: p, vel, life: 0.5 });
    }

    // Dano: sobe na hierarquia até achar quem tem userData.damage
    let o: THREE.Object3D | null = hit.object;
    while (o && typeof o.userData.damage !== 'function') o = o.parent;
    if (o) {
      (o.userData.damage as DamageFn)(CONFIG.damage, hit.point);
      this.hud.hit();
    }
  }

  setAmmo(mag: number, reserve: number): void {
    this.mag = mag;
    this.reserve = reserve;
    this.reloading = false;
    this.hud.setAmmo(this.mag, this.reserve);
  }

  addAmmo(amount: number): void {
    this.reserve += amount;
    this.hud.setAmmo(this.mag, this.reserve);
  }

  private startReload(): void {
    if (this.reloading || this.mag === CONFIG.magSize || this.reserve === 0) return;
    this.reloading = true;
    this.reloadT = 0;
    this.audio.click(0.5);
    this.hud.setStatus('RECARREGANDO...');
  }

  private finishReload(): void {
    const take = Math.min(CONFIG.magSize - this.mag, this.reserve);
    this.mag += take;
    this.reserve -= take;
    this.reloading = false;
    this.audio.click(1.3);
    this.hud.setAmmo(this.mag, this.reserve);
    this.hud.setStatus('');
  }

  private updateParticles(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      p.vel.y -= 9.8 * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.scale.setScalar(Math.max(p.life / 0.5, 0.01));
      if (p.life <= 0) {
        p.mesh.removeFromParent();
        this.particles.splice(i, 1);
      }
    }
  }
}

function makeHoleTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(0,0,0,1)');
  grad.addColorStop(0.35, 'rgba(15,12,10,0.9)');
  grad.addColorStop(1, 'rgba(30,25,20,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeFlashTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.3, 'rgba(255,200,120,0.8)');
  grad.addColorStop(1, 'rgba(255,120,0,0)');
  g.fillStyle = grad;
  g.beginPath();
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const r = i % 2 ? 12 : 32;
    g.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r);
  }
  g.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
