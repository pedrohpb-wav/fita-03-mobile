import * as THREE from 'three';
import { CONFIG } from './config';
import { LAYERS, setLayer } from './layers';
import type { Input } from './Input';
import type { Player } from './Player';
import type { AudioFx } from './AudioFx';

export interface CamSpot {
  name: string;
  position: THREE.Vector3;
  target: THREE.Vector3;
}

// Poses no espaço da câmera
const DOWN_POS = new THREE.Vector3(-0.2, -0.24, -0.33);
const DOWN_ROT = new THREE.Quaternion().setFromEuler(new THREE.Euler(-1.0, 0.45, 0.25));
const UP_POS = new THREE.Vector3(-0.09, -0.05, -0.22);
const UP_ROT = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.02, 0.18, 0.03));

// Data falsa da gravação
const FAKE_START = new Date(1998, 9, 31, 3, 12, 0).getTime();

export class Phone {
  readonly root = new THREE.Group();
  active = 0;
  raised = false;
  /** Desligado = só chiado e "SEM SINAL" (até ligar o sistema no escritório). */
  online = true;
  /** Bateria em % (câmeras e lanterna gastam). */
  battery = 100;
  flashlight = false;
  onCameraChange?: (index: number) => void;

  private cams: THREE.PerspectiveCamera[] = [];
  private names: string[] = [];
  private feed: THREE.WebGLRenderTarget;
  private screenMat: THREE.ShaderMaterial;
  private overlayCtx: CanvasRenderingContext2D;
  private overlayTex: THREE.CanvasTexture;
  private light: THREE.PointLight;
  private raiseBlend = 0;
  private spot: THREE.SpotLight;
  private lowWarned = 100;
  private message = '';
  private messageT = 0;
  private staticT = 0;
  /** Chiado "de verdade" (aleatório): só ele solta o Inquilino. Trocar de câmera não. */
  private glitchT = 0;
  /** Quais câmeras estão vendo movimento agora (o Story preenche). */
  motion: boolean[] = [];
  private feedTimer = 0;
  private time = 0;

  constructor(
    camera: THREE.PerspectiveCamera,
    spots: CamSpot[],
    private input: Input,
    private player: Player,
    private audio: AudioFx,
  ) {
    const w = CONFIG.feedWidth;
    const h = CONFIG.feedHeight;
    this.feed = new THREE.WebGLRenderTarget(w, h, {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
    });

    for (const s of spots) {
      const cam = new THREE.PerspectiveCamera(75, w / h, 0.05, 40);
      cam.position.copy(s.position);
      cam.lookAt(s.target);
      cam.layers.enable(LAYERS.ONLY_CAMERAS); // vê o corpo do jogador e a entidade
      cam.updateMatrixWorld();
      this.cams.push(cam);
      this.names.push(s.name);
    }

    // Textura com os textos do CCTV (CAM 01, REC, data)
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    this.overlayCtx = canvas.getContext('2d')!;
    this.overlayTex = new THREE.CanvasTexture(canvas);
    this.overlayTex.minFilter = THREE.NearestFilter;
    this.overlayTex.magFilter = THREE.NearestFilter;

    // Modelo provisório do celular (deitado, tipo gravando)
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(0.142, 0.078, 0.012),
      new THREE.MeshStandardMaterial({ color: 0x141417, roughness: 0.35, metalness: 0.3, emissive: 0x060607 }),
    );
    this.screenMat = new THREE.ShaderMaterial({
      uniforms: {
        uFeed: { value: this.feed.texture },
        uOverlay: { value: this.overlayTex },
        uTime: { value: 0 },
        uStatic: { value: 0 },
        uGain: { value: CONFIG.feedGain },
        uRes: { value: new THREE.Vector2(w, h) },
      },
      vertexShader: SCREEN_VERT,
      fragmentShader: SCREEN_FRAG,
    });
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.128, 0.072), this.screenMat);
    screen.position.z = 0.0065;
    this.root.add(body, screen);

    // A tela ilumina um pouquinho em volta (funciona como lanterna fraca)
    this.light = new THREE.PointLight(0xa8d8ff, 0.3, 4, 2);
    this.light.position.set(0, 0, 0.06);
    this.root.add(this.light);

    this.spot = new THREE.SpotLight(0xdfe8ff, 22, 16, 0.5, 0.65, 1.6);
    this.spot.position.set(-0.12, -0.08, 0);
    this.spot.target.position.set(-0.02, -0.05, -1);
    this.spot.visible = false;
    camera.add(this.spot, this.spot.target);

    camera.add(this.root);
    // "modo noturno" da câmera do celular: luz infravermelha que só as câmeras enxergam
    this.liveIR = new THREE.PointLight(0xffffff, 7, 10, 1.2);
    this.liveIR.layers.set(LAYERS.ONLY_CAMERAS);
    this.liveIR.position.set(0, 0, -0.4);
    this.liveIR.visible = false;
    camera.add(this.liveIR);
    this.root.position.copy(DOWN_POS);
    this.root.quaternion.copy(DOWN_ROT);
    // Camada VIEWMODEL: as câmeras de segurança não veem o celular,
    // senão a tela tentaria desenhar a si mesma.
    setLayer(this.root, LAYERS.VIEWMODEL);
  }

  /**
   * Troca a lista de câmeras (cada capítulo tem as suas). live = índice da câmera
   * do PRÓPRIO celular: ela anda com o jogador e mostra o que está na frente dele.
   */
  setCameras(spots: CamSpot[], live: number | null = null, start: Date | null = null): void {
    this.cams.length = 0;
    this.names.length = 0;
    for (const s of spots) {
      const cam = new THREE.PerspectiveCamera(75, CONFIG.feedWidth / CONFIG.feedHeight, 0.05, 40);
      cam.position.copy(s.position);
      cam.lookAt(s.target);
      cam.layers.enable(LAYERS.ONLY_CAMERAS);
      cam.updateMatrixWorld();
      this.cams.push(cam);
      this.names.push(s.name);
    }
    this.liveIndex = live;
    this.liveIR.visible = live !== null;
    this.active = Math.min(this.active, this.cams.length - 1);
    if (live !== null) this.active = live;
    this.motion = this.cams.map(() => false);
    if (start) this.fakeStart = start.getTime() - this.time * 1000;
  }

  /** Índice da câmera do próprio celular (ou null). */
  liveIndex: number | null = null;
  private liveIR: THREE.PointLight;
  private fakeStart = FAKE_START;
  private liveCamFrom: THREE.Camera | null = null;

  /** Posiciona a câmera do celular na frente do rosto do jogador (chamado a cada quadro). */
  updateLiveCamera(eye: THREE.Camera): void {
    this.liveCamFrom = eye;
    if (this.liveIndex === null) return;
    const cam = this.cams[this.liveIndex];
    eye.updateMatrixWorld();
    cam.position.set(0, -0.05, -0.45).applyMatrix4(eye.matrixWorld); // à frente do rosto: não vê o próprio corpo
    cam.quaternion.copy(eye.getWorldQuaternion(new THREE.Quaternion()));
    cam.updateMatrixWorld();
  }

  get isLive(): boolean { return this.liveIndex !== null && this.active === this.liveIndex; }

  get cameras(): THREE.PerspectiveCamera[] { return this.cams; }
  get feedTexture(): THREE.Texture { return this.feed.texture; }
  /** Sistema ligado E com bateria: só assim a câmera "segura" o Inquilino. */
  get working(): boolean { return this.online && this.battery > 0; }

  addBattery(amount: number): void {
    this.battery = Math.min(100, this.battery + amount);
    this.lowWarned = Math.max(this.lowWarned, this.battery);
  }

  /** Mensagem na tela do celular (SMS). */
  showMessage(text: string, seconds = 6): void {
    this.message = text;
    this.messageT = seconds;
    this.feedTimer = 1;
  }

  setFlashlight(on: boolean): void {
    this.flashlight = on && this.battery > 0;
    this.spot.visible = this.flashlight;
  }
  raise(): void { this.raised = true; }
  /** Interferência: a imagem chia e por um instante a câmera não "segura" ninguém. */
  glitch(seconds = 0.6): void {
    this.staticT = seconds;
    this.glitchT = seconds;
    this.audio.staticBurst(seconds);
  }
  get glitching(): boolean { return this.glitchT > 0.05; }

  /** Pula pra primeira câmera que está vendo movimento (ESPAÇO). */
  jumpToMotion(): boolean {
    const n = this.cams.length;
    for (let k = 1; k <= n; k++) {
      const i = (this.active + k) % n;
      if (this.motion[i]) {
        this.select(i);
        return true;
      }
    }
    return false;
  }
  get activeCamera(): THREE.PerspectiveCamera { return this.cams[this.active]; }
  /** 0 = abaixado, 1 = na frente do rosto */
  get raiseAmount(): number { return this.raiseBlend; }
  cameraName(i: number): string { return this.names[i]; }

  select(index: number): void {
    if (!this.online || index < 0 || index >= this.cams.length || index === this.active) return;
    this.active = index;
    this.staticT = 0.2;
    this.feedTimer = 1; // força redesenhar já
    this.audio.staticBurst();
    this.onCameraChange?.(index);
  }

  update(dt: number, aiming: boolean): void {
    const inp = this.input;
    this.time += dt;

    if (inp.wasPressed('KeyF')) {
      this.raised = !this.raised;
      this.audio.click(0.6);
    }
    if (inp.wasPressed('KeyT')) {
      this.setFlashlight(!this.flashlight);
      this.audio.click(this.flashlight ? 1.4 : 0.9);
    }

    // Bateria: câmeras (celular levantado) e lanterna gastam
    let drain = 0;
    if (this.online && this.raiseBlend > 0.5) drain += CONFIG.batteryDrainCams;
    if (this.flashlight) drain += CONFIG.batteryDrainLight;
    if (drain > 0 && this.battery > 0) {
      this.battery = Math.max(0, this.battery - drain * dt);
      for (const lvl of [20, 10, 5]) {
        if (this.battery <= lvl && this.lowWarned > lvl) {
          this.lowWarned = lvl;
          this.audio.lowBattery();
        }
      }
      if (this.battery <= 0) {
        this.setFlashlight(false);
        this.audio.staticBurst(0.6);
      }
    }
    if (this.messageT > 0) this.messageT -= dt;
    const n = this.cams.length;
    if (inp.wasPressed('KeyQ') || inp.wheel > 0) this.select((this.active + 1) % n);
    if (inp.wheel < 0) this.select((this.active - 1 + n) % n);
    for (let i = 0; i < Math.min(n, 9); i++) {
      if (inp.wasPressed(`Digit${i + 1}`)) this.select(i);
    }

    // Mirar abaixa o celular
    const want = this.raised && !aiming ? 1 : 0;
    this.raiseBlend = THREE.MathUtils.damp(this.raiseBlend, want, 10, dt);

    const bob = Math.min(this.player.speed / CONFIG.walkSpeed, 1.5) * (1 - this.raiseBlend * 0.6);
    const ph = this.player.bobPhase;
    this.root.position.lerpVectors(DOWN_POS, UP_POS, this.raiseBlend);
    this.root.position.x += Math.cos(ph + 0.6) * 0.01 * bob;
    this.root.position.y += -Math.abs(Math.sin(ph + 0.6)) * 0.012 * bob;
    this.root.quaternion.slerpQuaternions(DOWN_ROT, UP_ROT, this.raiseBlend);

    this.light.intensity = THREE.MathUtils.lerp(0.3, 1.4, this.raiseBlend);

    this.staticT = Math.max(0, this.staticT - dt);
    this.glitchT = Math.max(0, this.glitchT - dt);
    if (inp.wasPressed('Space') && this.working) {
      if (!this.raised) this.raised = true;
      if (!this.jumpToMotion()) this.audio.click(0.4);
    }
    this.screenMat.uniforms.uTime.value = this.time;
    this.screenMat.uniforms.uStatic.value = this.working ? this.staticT / 0.35 : this.battery <= 0 ? 0 : 0.85;
    this.screenMat.uniforms.uGain.value = this.battery <= 0 ? 0 : CONFIG.feedGain;
  }

  /** Renderiza a câmera ativa na textura da tela, em fps baixo. */
  renderFeed(renderer: THREE.WebGLRenderer, scene: THREE.Scene, dt: number): void {
    this.feedTimer += dt;
    if (this.feedTimer < 1 / CONFIG.feedFps) return;
    this.feedTimer = 0;

    this.drawOverlay();
    if (!this.working) return;
    if (this.isLive && this.liveCamFrom) this.updateLiveCamera(this.liveCamFrom);
    renderer.setRenderTarget(this.feed);
    withCameraFog(scene, () => renderer.render(scene, this.cams[this.active]));
    renderer.setRenderTarget(null);
  }

  private drawOverlay(): void {
    const g = this.overlayCtx;
    const w = CONFIG.feedWidth;
    const h = CONFIG.feedHeight;
    g.clearRect(0, 0, w, h);
    g.font = 'bold 13px monospace';
    g.textBaseline = 'top';
    g.shadowColor = 'black';
    g.shadowBlur = 2;
    g.textAlign = 'left';

    const center = (a: string, b: string) => {
      g.fillStyle = '#f2f2f2';
      g.textAlign = 'center';
      g.font = 'bold 13px monospace';
      g.fillText(a, w / 2, h / 2 - 14);
      g.font = '11px monospace';
      g.fillText(b, w / 2, h / 2 + 4);
      g.textAlign = 'left';
      g.font = 'bold 13px monospace';
    };

    if (this.battery <= 0) {
      g.fillStyle = '#000';
      g.fillRect(0, 0, w, h);
      if (Math.floor(this.time * 1.2) % 2 === 0) center('BATERIA ESGOTADA', 'procure pilhas ou um carregador');
    } else if (!this.online) {
      center('SEM SINAL', 'SISTEMA DE CÂMERAS DESLIGADO');
    } else {
      g.fillStyle = '#f2f2f2';
      g.fillText(this.isLive ? `● CÂMERA DO CELULAR` : `CAM ${String(this.active + 1).padStart(2, '0')}  ${this.names[this.active]}`, 8, 8);
      if (Math.floor(this.time * 1.5) % 2 === 0) {
        g.fillStyle = '#ff2a2a';
        g.beginPath();
        g.arc(w - 46, 14, 4, 0, Math.PI * 2);
        g.fill();
      }
      g.fillStyle = '#f2f2f2';
      g.fillText('REC', w - 38, 8);
      // detector de movimento: 1..7, as que veem algo piscam em vermelho
      const anyMotion = this.motion.some(Boolean);
      g.font = 'bold 11px monospace';
      for (let i = 0; i < this.cams.length; i++) {
        const x = 8 + i * 17;
        const on = this.motion[i];
        const blink = Math.floor(this.time * 4) % 2 === 0;
        g.fillStyle = i === this.active ? 'rgba(255,255,255,0.35)' : 'rgba(0,0,0,0.5)';
        g.fillRect(x, 26, 14, 14);
        g.fillStyle = on ? (blink ? '#ff3030' : '#ff9090') : '#bbbbbb';
        g.fillText(String(i + 1), x + 4, 28);
      }
      if (anyMotion) {
        g.fillStyle = '#ff5050';
        g.fillText('MOVIMENTO · [ESPAÇO]', 8 + this.cams.length * 17 + 4, 28);
      }
      g.font = 'bold 13px monospace';
      const d = new Date(this.fakeStart + this.time * 1000);
      const p = (x: number) => String(x).padStart(2, '0');
      g.fillText(
        `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}  ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`,
        8, h - 20,
      );
    }

    // bateria (canto de baixo)
    if (this.battery > 0) {
      const bx = w - 58;
      const by = h - 20;
      const low = this.battery <= 20;
      g.strokeStyle = low ? '#ff4040' : '#f2f2f2';
      g.lineWidth = 1.5;
      g.strokeRect(bx, by, 26, 11);
      g.fillStyle = low ? '#ff4040' : '#f2f2f2';
      g.fillRect(bx + 26, by + 3, 3, 5);
      g.fillRect(bx + 2, by + 2, 22 * (this.battery / 100), 7);
      g.font = '10px monospace';
      g.fillText(`${Math.ceil(this.battery)}%`, bx + 32, by + 1);
      g.font = 'bold 13px monospace';
    }

    // mensagem (SMS)
    if (this.messageT > 0 && this.battery > 0) {
      g.fillStyle = 'rgba(0,0,0,0.75)';
      g.fillRect(6, h - 66, w - 12, 40);
      g.fillStyle = '#7cff9a';
      g.font = 'bold 10px monospace';
      g.fillText('MENSAGEM · número desconhecido', 12, h - 62);
      g.fillStyle = '#ffffff';
      g.font = '12px monospace';
      g.fillText(this.message.slice(0, 44), 12, h - 46);
    }
    this.overlayTex.needsUpdate = true;
  }

}

/** Renderiza com a névoa mais fraca das câmeras de segurança. */
export function withCameraFog(scene: THREE.Scene, fn: () => void): void {
  const fog = scene.fog as THREE.FogExp2 | null;
  const old = fog ? fog.density : 0;
  if (fog) fog.density = CONFIG.feedFogDensity;
  fn();
  if (fog) fog.density = old;
}

const SCREEN_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const SCREEN_FRAG = /* glsl */ `
uniform sampler2D uFeed;
uniform sampler2D uOverlay;
uniform float uTime;
uniform float uStatic;
uniform float uGain;
uniform vec2 uRes;
varying vec2 vUv;

float rand(vec2 co) { return fract(sin(dot(co, vec2(12.9898, 78.233))) * 43758.5453); }

void main() {
  vec2 uv = vUv;
  float line = floor(uv.y * uRes.y);

  // Tremidinha horizontal por linha + faixa de tracking rolando
  float jitter = (rand(vec2(line, floor(uTime * 24.0))) - 0.5) * 0.004;
  float band = abs(fract(uv.y - uTime * 0.07) - 0.5);
  jitter += (1.0 - smoothstep(0.0, 0.025, band)) * 0.015;
  jitter += uStatic * (rand(vec2(line, uTime)) - 0.5) * 0.15;
  uv.x += jitter;

  vec3 col = texture2D(uFeed, uv).rgb;
  // Exposição tipo filme: clareia as sombras sem estourar os claros
  col = 1.0 - exp(-col * uGain * 2.0);
  col = pow(col, vec3(0.85));
  float lum = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(vec3(lum), col, 0.15) * vec3(0.85, 1.0, 0.9);
  // contraste: escuro fica escuro, claro fica claro (silhueta destaca)
  col = clamp((col - 0.5) * 1.25 + 0.5, 0.0, 1.0);

  float n = rand(floor(vUv * uRes) + fract(uTime) * 97.0);
  col += (n - 0.5) * 0.10;
  col *= 0.88 + 0.12 * sin(vUv.y * uRes.y * 3.14159);
  col = mix(col, vec3(n), clamp(uStatic, 0.0, 1.0));

  vec2 d = vUv - 0.5;
  col *= 1.0 - dot(d, d) * 1.3;

  vec4 ov = texture2D(uOverlay, vUv);
  col = mix(col, ov.rgb, ov.a);

  gl_FragColor = vec4(max(col, 0.0), 1.0);
}`;
