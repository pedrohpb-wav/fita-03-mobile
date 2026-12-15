import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { CONFIG } from './config';
import { LAYERS, setLayer } from './layers';
import type { Player } from './Player';
import { HumanActor, phoneProp } from './Actors';
import { revolverModel } from './Revolver';

/**
 * O corpo do personagem. Em primeira pessoa você não vê ele,
 * mas as câmeras de segurança veem (camada ONLY_CAMERAS).
 * Padrão: o Davi esculpido (Actors.ts). Com CONFIG.sculptedDavi = false, carrega o
 * FBX + animações do Mixamo; se não achar nenhum, usa um boneco provisório.
 */
export class PlayerBody {
  readonly root = new THREE.Group();
  private mixer: THREE.AnimationMixer | null = null;
  private actions: Record<string, THREE.AnimationAction> = {};
  private current = '';
  /** true enquanto uma cutscene controla o ator */
  cutscene = false;

  /** Davi esculpido (quando CONFIG.sculptedDavi). */
  actor: HumanActor | null = null;
  /** O que o celular/arma estão fazendo, pra pose do corpo combinar. */
  phoneUp = false;
  /** null = precisa recolocar o revólver na mão (depois de uma cutscene, por exemplo) */
  gunHeld: boolean | null = null;
  hasGun = true;

  constructor(private player: Player) {
    this.makePlaceholder();
    setLayer(this.root, LAYERS.ONLY_CAMERAS);
    if (CONFIG.sculptedDavi) this.loadSculpted();
    else this.load();
  }

  private loadSculpted(): void {
    const a = new HumanActor('davi', () => {
      this.root.clear();
      this.root.add(a.root);
      a.holdIn('L', phoneProp());
      setLayer(this.root, this.layer);
    });
    a.external = true;
    this.actor = a;
  }

  private layer: number = LAYERS.ONLY_CAMERAS;
  /** Nas cutscenes de cinema o corpo vai pra camada do mundo (a câmera de cinema só vê ela). */
  setFilm(on: boolean): void {
    this.layer = on ? LAYERS.WORLD : LAYERS.ONLY_CAMERAS;
    setLayer(this.root, this.layer);
  }

  private makePlaceholder(): void {
    const mat = new THREE.MeshStandardMaterial({ color: 0x6b6f78, roughness: 0.9 });
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.9, 4, 10), mat);
    torso.position.y = 0.9;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 10), mat);
    head.position.y = 1.62;
    this.root.add(torso, head);
  }

  private async load(): Promise<void> {
    const loader = new FBXLoader();
    let model: THREE.Group;
    try {
      model = await loader.loadAsync(CONFIG.characterModel);
    } catch {
      console.info(`[PlayerBody] ${CONFIG.characterModel} não encontrado, usando boneco provisório.`);
      return;
    }

    model.scale.setScalar(CONFIG.characterScale);
    this.fitHeight(model);
    model.traverse((o: THREE.Object3D) => {
      // Mixamo + SkinnedMesh às vezes some por culling errado
      if ((o as THREE.Mesh).isMesh) o.frustumCulled = false;
    });

    this.root.clear();
    this.root.add(model);
    setLayer(this.root, LAYERS.ONLY_CAMERAS);

    this.mixer = new THREE.AnimationMixer(model);

    // Animação que já veio dentro do arquivo do personagem vira "idle" se não tiver outra
    if (model.animations[0]) this.addClip('idle', model.animations[0]);

    for (const [name, url] of Object.entries(CONFIG.characterAnimations)) {
      try {
        const anim = await loader.loadAsync(url);
        if (anim.animations[0]) this.addClip(name, anim.animations[0]);
      } catch {
        console.info(`[PlayerBody] animação "${name}" (${url}) não encontrada, pulando.`);
      }
    }
    this.current = '';
  }

  /**
   * Redimensiona o modelo pra ter CONFIG.characterHeight de altura e encosta os pés no chão.
   * Mede pelos OSSOS (dedão do pé até o topo da cabeça), que é o jeito confiável em FBX
   * do Mixamo: a caixa da malha com esqueleto costuma vir errada e afundava o personagem.
   */
  private fitHeight(model: THREE.Object3D): void {
    const measure = (): [number, number] => {
      model.updateMatrixWorld(true);
      let min = Infinity;
      let max = -Infinity;
      const p = new THREE.Vector3();
      model.traverse((o: THREE.Object3D) => {
        if ((o as THREE.Bone).isBone) {
          o.getWorldPosition(p);
          min = Math.min(min, p.y);
          max = Math.max(max, p.y);
        }
      });
      if (min === Infinity) {
        // sem esqueleto: usa a geometria (sem deformação)
        const box = new THREE.Box3();
        model.traverse((o: THREE.Object3D) => {
          const mesh = o as THREE.Mesh;
          if (!mesh.isMesh) return;
          mesh.geometry.computeBoundingBox();
          box.union(mesh.geometry.boundingBox!.clone().applyMatrix4(mesh.matrixWorld));
        });
        return [box.min.y, box.max.y];
      }
      // o osso do topo da cabeça fica um pouco abaixo da "pele"
      return [min, min + (max - min) * 1.04];
    };

    if (CONFIG.characterHeight) {
      const [lo, hi] = measure();
      const h = hi - lo;
      if (h > 0.001) {
        model.scale.multiplyScalar(CONFIG.characterHeight / h);
        console.info(`[PlayerBody] altura original ${h.toFixed(2)} → ${CONFIG.characterHeight}m`);
      }
    }
    const [lo] = measure();
    model.position.y += -lo + CONFIG.characterYOffset;
  }

  private addClip(name: string, clip: THREE.AnimationClip): void {
    if (!this.mixer) return;
    // Animações do Mixamo trazem a posição do quadril em outra escala (cm) e puxavam o
    // corpo pra dentro do chão (só a cabeça ficava pra fora). Fica só a rotação.
    clip.tracks = clip.tracks.filter((t: THREE.KeyframeTrack) => !t.name.endsWith('.position'));
    clip.name = name;
    this.actions[name]?.stop();
    this.actions[name] = this.mixer.clipAction(clip);
  }

  private play(name: string): void {
    if (!this.actions[name]) name = 'idle';
    const next = this.actions[name];
    if (!next || name === this.current) return;
    const prev = this.actions[this.current];
    next.reset().fadeIn(0.25).play();
    prev?.fadeOut(0.25);
    this.current = name;
  }

  update(dt: number): void {
    if (this.actor) {
      // cutscenes posicionam o ator direto; no jogo ele segue o jogador
      if (!this.cutscene) {
        this.root.position.copy(this.player.position);
        this.root.rotation.y = this.player.yaw + Math.PI;
        this.actor.root.rotation.y = 0;
        this.actor.speed = this.player.speed;
        this.actor.pose(this.player.aiming && this.hasGun ? 'mirando' : this.phoneUp ? 'celular' : 'neutro', 6);
      }
      if (this.hasGun !== this.gunHeld && !this.cutscene) {
        this.gunHeld = this.hasGun;
        const g = this.hasGun ? revolverModel(() => setLayer(this.root, this.layer)) : null;
        if (g) { g.rotation.x = -Math.PI / 2; g.position.set(0, -0.02, 0.02); }
        this.actor.holdIn('R', g);
        setLayer(this.root, this.layer);
      }
      this.actor.update(dt);
      return;
    }
    this.root.position.copy(this.player.position);
    // Mixamo olha pra +Z; o jogador olha pra -Z quando yaw = 0
    this.root.rotation.y = this.player.yaw + Math.PI;

    if (!this.mixer) return;
    const s = this.player.speed;
    let state = 'idle';
    if (s > CONFIG.walkSpeed + 0.4) state = 'run';
    else if (s > 0.3) state = 'walk';
    else if (this.player.aiming) state = 'aim';
    this.play(state);
    this.mixer.update(dt);
  }
}
