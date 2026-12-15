import * as THREE from 'three';
import type { GameCtx } from './Story';
import type { InvItem } from './Inventory';
import type { ViewMode } from './PostFX';
import { HumanActor, phoneProp } from './Actors';
import { buildLocadora, LOC, type Locadora } from './Locadora';
import { saveProgress, setAutoContinue, clearProgress } from './Settings';
import { CONFIG } from './config';

/**
 * CAPÍTULO 2 · VÍDEO CENTRAL
 *
 * O Davi vai atrás da origem da FITA 03: a locadora do seu Elias, fechada desde 2003.
 * Mecânica nova: a CAM 01 do celular é a câmera do PRÓPRIO celular. O Inquilino anda
 * atrás do Davi o tempo todo e só aparece (e só trava) na tela do celular erguido.
 * Com a energia de volta, as câmeras velhas da loja entram na lista.
 */

type Cp = 'novo' | 'rua' | 'dentro' | 'energia' | 'copias' | 'fuga';
type Threat = 'none' | 'stalk' | 'hunt';

export interface Cap2Save {
  chapter: 2;
  cp: Cp;
  flags: Flags2;
  notes: string[];
  ammo: [number, number];
  battery: number;
  pilhas: number;
}

const freshFlags = () => ({
  beco: false,
  liveDica: false,
  peDeCabra: false,
  cadeado: false,
  energia: false,
  notaElias: false,
  livro: false,
  fbA: false,
  capa: false,
  copiasAberta: false,
  fbB: false,
  matrizTirada: false,
  portaAco: false,
  shutterTry: false,
});
type Flags2 = ReturnType<typeof freshFlags>;

const TUNING = {
  stalkSpeed: 0.55,
  huntSpeed: 1.0,
  huntGain: 0.25,
  rampUp: 1.6,
  killDist: 0.95,
  stun: 3.0,
  glitchStalk: [13, 19] as [number, number],
  glitchHunt: [9, 14] as [number, number],
  interactDist: 2.0,
  phoneRaised: 0.7,
  crankTime: 6.0,
};

const VOICE: Record<string, number> = {
  'Davi': 1.0, 'Seu Elias': 0.9, 'Tio Osvaldo': 0.82, 'Elias (1987)': 1.0,
};

const INTRO = [
  '1º DE NOVEMBRO DE 2026 · 23:10',
  'A FITA 03 não pega fogo. Embaixo da etiqueta, um adesivo velho:\nVÍDEO CENTRAL · SANTA RITA · CÓPIA.',
  'A Vídeo Central foi a única locadora de Santa Rita.\nFechou em novembro de 2003, quando o dono, seu Elias, sumiu.',
  'A loja estava trancada por dentro.\nAs câmeras estavam gravando.',
];

const OUTRO = [
  'A matriz não tem adesivo de cópia. Ela é a primeira.',
  'Tudo que ela gravou continua lá dentro.\nO Inquilino. O seu Elias. O tio Osvaldo.',
  'E agora ela está no banco do passageiro do carro do Davi.',
];

/** Documentos do capítulo (leitor de bilhetes: papel + transcrição + comentário do Davi). */
const DOCS: Record<string, { title: string; text: string; comment: string; panic: number }> = {
  notaElias: {
    title: 'BILHETE · MESA DO ELIAS', panic: 0.55,
    text: `13/11/2003

Já são 16 anos. Achei que picando ele em cem fitas ele ia sumir aos pouquinhos, igual fita velha que perde a cor.

Não sumiu. Cada cópia que voltou pra loja veio mais pesada.

A matriz não para de copiar. Se eu tirar ela do aparelho, os pedaços voltam pra casa. Todos.

Hoje eu tiro. Alguém tem que segurar ele inteiro.`,
    comment: '"Cem fitas." A do tio era uma delas. O Elias tentou fazer exatamente o que eu tô fazendo agora... e sumiu na mesma noite.',
  },
  livro: {
    title: 'LIVRO DE LOCAÇÃO · BALCÃO', panic: 0.15,
    text: `OUTUBRO / 1998

02/10  Dona Cida — Ghost (dev. 04/10)
05/10  Jairzinho do posto — Karatê na Periferia (ATRASO)
09/10  Osvaldo Ramos — 12 fitas "virgens" (caixa preta) — PAGO
09/10  Osvaldo Ramos — volta amanhã? NÃO ATENDER

0987 — O INQUILINO — NÃO ALUGAR
(prateleira de terror, embaixo, atrás das outras)`,
    comment: 'A letra muda na linha do tio. Treme. E a fita "O Inquilino" tá escondida na prateleira de terror. 0987: setembro de 87.',
  },
  capa: {
    title: 'CAPA · "O INQUILINO" (1987)', panic: 0.35,
    text: `O INQUILINO
ele não paga. ele não sai.

(dentro da capa, sem fita, um cartão de cliente do Elias:)

SALA DE CÓPIAS
SENHA: 1987
não deixa ela parar.`,
    comment: 'Não tem fita dentro. Nunca teve: isso aqui é um aviso, não um filme. A senha da sala de cópias é 1987.',
  },
};

const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _frustum = new THREE.Frustum();
const _ray = new THREE.Raycaster();
const _box = new THREE.Box3();

interface Interactable {
  pos: THREE.Vector3;
  label: () => string;
  enabled: () => boolean;
  use: () => void;
}

export class Chapter2 {
  playerControl = false;
  cctvView: THREE.PerspectiveCamera | null = null;
  finished = false;
  staticAmt = 0;
  fear = 0;
  viewMode: ViewMode = 'cctv';
  letterbox = 0;
  flash = 0;
  hasGun = true;

  private loc: Locadora;
  private f: Flags2 = freshFlags();
  private cp: Cp = 'rua';
  private snapshot: Cap2Save | null = null;
  private phase: 'waiting' | 'intro' | 'play' | 'cutscene' | 'end' | 'dead' = 'waiting';
  private threat: Threat = 'none';
  private interactables: Interactable[] = [];
  private notes = new Set<string>();
  private pilhas = 2;
  private noteOpen = false;
  private noteFromInv = false;
  private overlayT = 0;
  private letterTarget = 0;
  private flashWas = false;
  private time = 0;
  private glitchT = 14;
  private stunT = 0;
  private chaseBlend = 0;
  private navT = 0;
  private motionT = 0;
  private heartbeatT = 0;
  private stepDist = 0;
  private lastEntity = new THREE.Vector3();
  private cranking = 0;
  private crankSoundT = 0;
  private lurk: THREE.Vector3[] = [];
  private elias: HumanActor;
  private osvaldo: HumanActor;
  private carPath: THREE.Vector3[] = [];
  private carSpeed = 0;
  private carPathDone: (() => void) | null = null;
  private room = 'rua';
  private extraCam = new THREE.PerspectiveCamera(70, 16 / 9, 0.05, 30);

  constructor(private g: GameCtx) {
    this.loc = buildLocadora(g.scene, g.level.colliders, g.level.shootables);
    const actor = (name: string) => {
      const a = new HumanActor(name);
      a.root.visible = false;
      g.scene.add(a.root);
      return a;
    };
    this.elias = actor('elias');
    this.osvaldo = actor('osvaldo');
    this.extraCam.layers.enable(1);
    const S = this.loc.spots;
    const W = (x: number, z: number) => new THREE.Vector3(LOC.x + x, 0, LOC.z + z);
    this.lurk = [S.cacamba, W(7.2, -3), W(-5.0, 7.0), W(0, -5.5), W(-4.5, -3.0), W(4.6, 5.8), W(-8, -11)];
    this.setupInteractables();
  }

  // ==========================================================================
  //  INÍCIO / SAVE
  // ==========================================================================

  start(save: Cap2Save | null): void {
    const { phone, weapon, ext, level } = this.g;
    // a casa e o posto ficam pra trás: só a locadora liga
    ext.setZone('nenhum');
    level.setMode('blackout');
    level.entity.visible = false;
    this.loc.setActive(true);
    const fog = this.g.scene.fog as THREE.FogExp2;
    fog.density = 0.055;
    phone.online = true;
    this.g.audio.rain(true);
    phone.setCameras([{ name: 'CELULAR', position: new THREE.Vector3(), target: new THREE.Vector3(0, 0, -1) }], 0, new Date(2026, 10, 1, 23, 12));
    phone.updateLiveCamera(this.g.camera);
    this.hasGun = true;
    this.g.body.hasGun = true;
    this.g.hud.setGun(true);
    ext.car.position.copy(this.loc.spots.carro);
    ext.car.rotation.y = -Math.PI / 2;
    ext.setHeadlights(false);

    if (!save || save.cp === 'novo') {
      weapon.setAmmo(CONFIG.magSize, 12);
      phone.battery = 85;
      this.intro();
      return;
    }
    this.cp = save.cp;
    this.snapshot = save;
    this.f = { ...freshFlags(), ...save.flags };
    save.notes.forEach((n) => this.notes.add(n));
    weapon.setAmmo(Math.min(save.ammo[0], CONFIG.magSize), Math.max(save.ammo[1], 6));
    phone.battery = Math.max(save.battery, 40);
    this.pilhas = save.pilhas;
    this.applyWorldState();
    const S = this.loc.spots;
    const spawn: Record<Cp, [THREE.Vector3, number]> = {
      novo: [S.calcada, 0], rua: [S.calcada, 0], dentro: [S.deposito, 0],
      energia: [S.corredor, 0], copias: [S.copias, Math.PI], fuga: [S.matrizFrente, 0],
    };
    const [pos, yaw] = spawn[save.cp];
    this.g.player.spawn(pos.clone().setY(0), yaw);
    this.beginPlay();
    if (this.f.liveDica) this.startThreat(this.f.matrizTirada ? 'hunt' : 'stalk');
  }

  private applyWorldState(): void {
    const L = this.loc;
    if (this.f.cadeado) { L.breakPadlock(); L.backDoor.open(true); }
    if (this.f.energia) this.powerState(true);
    if (this.f.capa) L.hideProp('fitaInquilino');
    if (this.f.copiasAberta) L.copyDoor.open(true);
    if (this.f.matrizTirada) {
      L.setPower(false);
      L.setTvs('off');
      L.hideProp('matriz');
      if (this.f.cadeado) L.backDoor.close();
    }
    L.rebuildNav();
  }

  private powerState(on: boolean): void {
    const { phone } = this.g;
    this.loc.setPower(on);
    if (on) {
      phone.setCameras([{ name: 'CELULAR', position: new THREE.Vector3(), target: new THREE.Vector3(0, 0, -1) }, ...this.loc.storeCams], 0);
      this.loc.setTvs('feed', phone.feedTexture);
    }
  }

  private saveData(): Cap2Save {
    return {
      chapter: 2, cp: this.cp, flags: { ...this.f }, notes: [...this.notes],
      ammo: [this.g.weapon.mag, this.g.weapon.reserve], battery: this.g.phone.battery, pilhas: this.pilhas,
    };
  }

  private checkpoint(cp: Cp): void {
    this.cp = cp;
    this.snapshot = this.saveData();
    saveProgress(this.snapshot);
    this.g.hud.toast('● CHECKPOINT');
  }

  skip(): void {
    if (this.phase === 'intro') this.g.seq.skip();
  }

  private beginPlay(): void {
    this.phase = 'play';
    this.cctvView = null;
    this.g.hud.showCctv(null);
    this.g.hud.showCine(false);
    this.setControl(true);
    this.g.hud.setObjective(this.objective());
  }

  // ==========================================================================
  //  CINEMA (mesmas ferramentas do capítulo 1)
  // ==========================================================================

  private film(mode: 'film' | 'flashback' | null): void {
    const { hud, body, cinema, phone } = this.g;
    if (mode) {
      if (this.cctvView !== cinema.camera) this.flashWas = phone.flashlight;
      phone.setFlashlight(false);
      cinema.setFill(mode === 'flashback' ? 3.2 : 2.2);
      this.cctvView = cinema.camera;
      this.viewMode = mode;
      this.letterTarget = 1;
      hud.showCctv(null);
      hud.setFilm(true);
      body.setFilm(true);
    } else {
      cinema.setFill(0);
      if (this.cctvView === cinema.camera && this.flashWas) phone.setFlashlight(true);
      this.flashWas = false;
      this.cctvView = null;
      this.viewMode = 'cctv';
      this.letterTarget = 0;
      hud.setFilm(false);
      hud.caption(null);
      body.setFilm(false);
    }
  }

  private cctvCam(cam: THREE.PerspectiveCamera, label: string): void {
    this.g.cinema.setFill(0);
    this.cctvView = cam;
    this.viewMode = 'cctv';
    this.letterTarget = 0;
    this.g.hud.setFilm(false);
    this.g.hud.caption(null);
    this.g.hud.showCctv(label);
  }

  private daviCut(on: boolean): HumanActor | null {
    const { body, player } = this.g;
    const a = body.actor;
    body.cutscene = on;
    if (!a) return null;
    if (on) {
      body.root.position.set(0, 0, 0);
      body.root.rotation.set(0, 0, 0);
      a.external = false;
      a.speed = 0;
      a.place(player.position.x, player.position.z, player.yaw + Math.PI);
      a.root.visible = true;
    } else {
      body.root.add(a.root);
      a.place(0, 0, 0);
      a.external = true;
      a.lookTarget = null;
      a.holdIn('L', phoneProp());
      a.holdIn('R', null);
      body.gunHeld = null;
    }
    return a;
  }

  private show(a: HumanActor, p: THREE.Vector3, yaw: number, pose = 'neutro'): HumanActor {
    a.root.visible = true;
    a.place(p.x, p.z, yaw);
    a.pose(pose as never, 100);
    a.lookTarget = null;
    return a;
  }

  private hideActors(): void {
    for (const a of [this.elias, this.osvaldo]) {
      a.root.visible = false;
      a.lookTarget = null;
      a.holdIn('L', null);
      a.holdIn('R', null);
    }
  }

  private async talk(lines: [string, string, number?][], from?: Record<string, THREE.Object3D>): Promise<void> {
    const { hud, audio, seq } = this.g;
    for (const [who, text, dur] of lines) {
      const d = dur ?? Math.max(2.2, text.length / 15 + 1.2);
      hud.say(who ? `${who}: ${text}` : text, d + 0.3);
      const src = from?.[who];
      const pos = src ? src.getWorldPosition(new THREE.Vector3()).setY(1.6) : undefined;
      if (who) audio.voice(pos, Math.min(d - 0.4, text.length / 13), VOICE[who] ?? 1);
      await seq.waitLine(d);
    }
  }

  private async memoryIn(caption: string): Promise<void> {
    const { audio, seq, body, level } = this.g;
    this.flash = 1;
    audio.duck(60, 0.15);
    audio.staticBurst(0.25);
    this.loc.setMemory(true);
    this.loc.setTvs('bars');
    level.entity.visible = false;
    body.root.visible = false;
    this.film('flashback');
    this.g.hud.caption(caption);
    await seq.wait(0.3);
  }

  private async memoryOut(): Promise<void> {
    const { audio, seq, body, phone } = this.g;
    this.flash = 1;
    audio.staticBurst(0.3);
    audio.duck(0.1, 1);
    this.loc.setMemory(false);
    if (this.f.energia && !this.f.matrizTirada) this.loc.setTvs('feed', phone.feedTexture);
    else this.loc.setTvs(this.f.matrizTirada ? 'off' : 'off');
    this.hideActors();
    body.root.visible = true;
    this.film('film');
    this.g.hud.caption(null);
    await seq.wait(0.3);
  }

  private endScene(): void {
    const { player, body } = this.g;
    const a = body.actor;
    if (a && body.cutscene) player.spawn(a.root.position.clone().setY(0), a.root.rotation.y + Math.PI);
    this.daviCut(false);
    this.film(null);
    this.hideActors();
    this.phase = 'play';
    this.setControl(true);
    this.g.hud.setObjective(this.objective());
  }

  private driveCar(points: THREE.Vector3[], speed: number): Promise<void> {
    this.carPath = points.map((p) => p.clone());
    this.carSpeed = speed;
    return new Promise((res) => { this.carPathDone = res; });
  }

  private updateCar(dt: number): void {
    const car = this.g.ext.car;
    if (!this.carPath.length) return;
    const t = this.carPath[0];
    const dx = t.x - car.position.x, dz = t.z - car.position.z;
    const d = Math.hypot(dx, dz);
    const step = this.carSpeed * dt;
    if (d <= step) {
      car.position.x = t.x; car.position.z = t.z;
      this.carPath.shift();
      if (!this.carPath.length) { this.carPathDone?.(); this.carPathDone = null; this.g.audio.engine(null); }
    } else {
      car.position.x += (dx / d) * step;
      car.position.z += (dz / d) * step;
      let dy = Math.atan2(dx, dz) - car.rotation.y;
      dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      car.rotation.y += dy * Math.min(1, dt * 5);
      this.g.audio.engine({ x: car.position.x, y: 0.6, z: car.position.z }, 1 + this.carSpeed * 0.06);
    }
  }

  private sms(text: string): void {
    if (this.phase === 'dead') return;
    this.g.audio.vibrate();
    this.g.phone.showMessage(text);
    this.g.hud.sms(text);
  }

  private setControl(on: boolean, keepViewmodels = false): void {
    const { weapon, phone, hud } = this.g;
    this.playerControl = on;
    weapon.root.visible = (on || keepViewmodels) && this.hasGun;
    phone.root.visible = on || keepViewmodels;
    hud.setGameplay(on);
    if (!on) hud.setPrompt(null);
  }

  // ==========================================================================
  //  ROTEIRO
  // ==========================================================================

  private async intro(): Promise<void> {
    const { hud, seq, cinema, ext, audio } = this.g;
    const S = this.loc.spots;
    this.phase = 'intro';
    this.setControl(false);
    hud.showCine(true);
    hud.setCineHint('ESPAÇO / CLIQUE avança · ENTER pula a intro');
    hud.cineText('CAPÍTULO 2\nVÍDEO CENTRAL', true);
    await seq.waitLine(3.5);
    for (const line of INTRO) {
      hud.cineText(line);
      await seq.waitLine(line.length / 26 + line.length / 11 + 2.5);
    }
    hud.cineText('');
    hud.showCine(false);

    // o carro chega na rua molhada
    const car = ext.car;
    const W = (x: number, z: number) => new THREE.Vector3(LOC.x + x, 0, LOC.z + z);
    car.position.copy(W(-30, 15.6));
    car.rotation.y = Math.PI / 2;
    ext.setHeadlights(true);
    this.film('film');
    hud.caption('SANTA RITA · RUA QUINZE · 23:10');
    cinema.watch([LOC.x + 6, 0.35, LOC.z + 13.2], car, [0, 0.9, 0], { fov: 32, shake: 0.2 });
    await this.driveCar([W(-8, 15.6), S.carro], 6);
    seq.endSkip();
    await seq.wait(0.6);
    ext.setHeadlights(false);
    // Davi sai e olha o letreiro apagado (contra-plongée da calçada)
    const davi = this.daviCut(true);
    audio.carDoor({ x: S.carro.x, y: 1, z: S.carro.z });
    if (davi) {
      davi.place(S.carro.x + 0.6, S.carro.z - 1.2, Math.PI);
      davi.root.visible = true;
      cinema.watch([LOC.x - 1.5, 0.4, LOC.z + 9.0], davi.root, [0, 1.55, 0], { fov: 30, shake: 0.12 });
      await davi.walkTo([[S.calcada.x - 1.2, S.calcada.z + 0.8], [S.calcada.x, S.calcada.z]], 1.0);
      davi.lookTarget = new THREE.Vector3(LOC.x, 3.7, LOC.z + 8.2);
    }
    cinema.move([LOC.x - 0.8, 0.5, LOC.z + 12.4], [LOC.x - 0.4, 0.6, LOC.z + 11.6], [LOC.x, 3.7, LOC.z + 8], [LOC.x, 3.4, LOC.z + 8], 6, { fov: 34 });
    await this.talk([
      ['Davi', 'Vídeo Central.'],
      ['Davi', 'Eu alugava desenho aqui. O seu Elias deixava eu levar dois pelo preço de um.'],
    ]);
    this.sms('a loja tá aberta pra você, Davi.');
    await seq.wait(2.2);
    await this.talk([['Davi', '...Ninguém mais tem esse número.']]);
    this.endScene();
    this.checkpoint('rua');
    hud.say('Capítulo 2: no celular, a CAM 01 agora é a CÂMERA DO PRÓPRIO CELULAR. [F] levanta o celular.', 7);
  }

  /** Beco: a câmera do celular mostra ele pela primeira vez. */
  private async firstSighting(): Promise<void> {
    const { level, hud, audio, seq, phone } = this.g;
    this.f.liveDica = true;
    this.placeEntity(this.loc.spots.cacamba, this.g.player.position);
    level.entity.visible = true;
    level.setEntityFrozen(true);
    phone.select(0);
    audio.duck(4, 0.2);
    audio.setEntityBreath({ x: this.loc.spots.cacamba.x, y: 1.3, z: this.loc.spots.cacamba.z }, 0.8);
    await seq.wait(1.4);
    hud.say('Davi: ...Ele veio junto.', 3);
    await seq.wait(3);
    hud.say('Pela câmera do celular ele fica parado. Abaixou o celular, ele anda. Ouça os passos.', 6);
    await seq.wait(2.5);
    this.startThreat('stalk');
    this.checkpoint(this.f.cadeado ? 'dentro' : 'rua');
  }

  private async breakIn(): Promise<void> {
    const { hud, audio, seq } = this.g;
    this.f.cadeado = true;
    this.loc.breakPadlock();
    audio.bang(this.loc.spots.cadeado);
    await seq.wait(0.5);
    this.loc.backDoor.open();
    audio.creak(this.loc.spots.portaFundos, 0.6);
    hud.say('Davi: Abriu.', 2);
    this.loc.rebuildNav();
    this.checkpoint('dentro');
    hud.setObjective(this.objective());
    // nunca ergueu o celular no beco? ele aparece mesmo assim
    if (!this.f.liveDica) setTimeout(() => { if (!this.f.liveDica && this.phase === 'play') this.firstSighting(); }, 2500);
  }

  private async powerOn(): Promise<void> {
    const { hud, audio, seq, cinema, phone } = this.g;
    this.f.energia = true;
    this.phase = 'cutscene';
    this.setControl(false);
    audio.click(0.7);
    await seq.wait(0.4);
    audio.click(1.3);
    this.powerState(true);
    audio.staticBurst(0.8);
    // plano: o corredor acendendo, a cortina vermelha balançando lá no fim
    const davi = this.daviCut(true);
    if (davi) davi.root.visible = true;
    this.film('film');
    cinema.move([LOC.x - 2.0, 1.6, LOC.z - 1.0], [LOC.x - 1.4, 1.6, LOC.z - 0.9], [LOC.x + 3.5, 1.3, LOC.z - 0.8], [LOC.x + 3.5, 1.3, LOC.z - 0.7], 5, { fov: 36 });
    await seq.wait(1.4);
    audio.duck(4, 0.3);
    await this.talk([['Davi', 'As TVs... ligaram todas juntas.']]);
    // as câmeras velhas da loja entram no celular
    this.cctvCam(phone.cameras[1], 'CAM 02  SALÃO');
    this.staticAmt = 0.6;
    await seq.wait(2.2);
    this.endScene();
    this.checkpoint('energia');
    hud.say('As câmeras da loja entraram no celular: [Q] / rodinha troca · [1-6] direto · [ESPAÇO] pula pra câmera com movimento', 7);
    await seq.wait(7.5);
    this.sms('bem-vindo de volta.');
  }

  // --- FLASHBACK A · 09/10/1998 · o tio compra as fitas -------------------------------
  private async flashbackBalcao(): Promise<void> {
    const { cinema, seq, audio } = this.g;
    const S = this.loc.spots;
    this.f.fbA = true;
    this.phase = 'cutscene';
    this.setControl(false);
    this.daviCut(true);
    const threatWas = this.pauseThreat();
    await this.memoryIn('09 DE OUTUBRO DE 1998 · VÍDEO CENTRAL');
    const elias = this.show(this.elias, S.balcaoDentro, 0, 'apoiadoBalcao');
    const tio = this.show(this.osvaldo, S.balcaoCliente, Math.PI);
    const who = { 'Seu Elias': elias.root, 'Tio Osvaldo': tio.root };
    elias.lookTarget = tio.root.position.clone().setY(1.6);
    tio.lookTarget = elias.root.position.clone().setY(1.6);
    const overTio = () => cinema.cut([S.balcaoCliente.x + 0.45, 1.65, S.balcaoCliente.z + 0.6], [S.balcaoDentro.x, 1.5, S.balcaoDentro.z], { fov: 34 });
    const overElias = () => cinema.cut([S.balcaoDentro.x - 0.5, 1.62, S.balcaoDentro.z - 0.45], [S.balcaoCliente.x, 1.55, S.balcaoCliente.z], { fov: 34 });
    cinema.move([LOC.x - 1.5, 1.4, LOC.z + 6.5], [LOC.x - 0.6, 1.4, LOC.z + 5.6], [S.balcaoDentro.x, 1.2, S.balcaoDentro.z + 0.6], [S.balcaoDentro.x, 1.2, S.balcaoDentro.z + 0.6], 6, { fov: 38 });
    await seq.wait(2.2);
    overElias();
    await this.talk([['Tio Osvaldo', 'Doze fitas virgens, Elias. Das boas.']], who);
    overTio();
    elias.pose('pegando');
    audio.click(0.4);
    await this.talk([['Seu Elias', 'Das boas eu não tenho mais. Tenho essas.']], who);
    elias.pose('apoiadoBalcao');
    overElias();
    await this.talk([['Tio Osvaldo', 'Tão sem lacre.']], who);
    overTio();
    await this.talk([['Seu Elias', 'Fita é fita, Osvaldo. Grava por cima e pronto.']], who);
    cinema.move([S.balcaoCliente.x + 0.3, 1.6, S.balcaoCliente.z - 0.6], [S.balcaoCliente.x + 0.25, 1.6, S.balcaoCliente.z - 0.75], [S.balcaoCliente.x, 1.6, S.balcaoCliente.z], [S.balcaoCliente.x, 1.6, S.balcaoCliente.z], 6, { fov: 28 });
    await seq.wait(1.0);
    await this.talk([['Tio Osvaldo', '...Tem alguma coisa nelas, não tem?']], who);
    overTio();
    elias.lookTarget = new THREE.Vector3(LOC.x - 5.6, 2.8, LOC.z + 7.6); // olha pra câmera da loja
    await seq.wait(1.4);
    await this.talk([['Seu Elias', 'Leva. Tá pago. E não volta aqui pra devolver.']], who);
    await this.memoryOut();
    await this.talk([['Davi', 'Ele sabia. Ele empurrou essas fitas pro tio sabendo.']]);
    this.endScene();
    this.resumeThreat(threatWas);
  }

  // --- FLASHBACK B · 1987 · a inauguração e a primeira cópia --------------------------
  private async flashbackMatriz(): Promise<void> {
    const { cinema, seq, audio, level } = this.g;
    const S = this.loc.spots;
    const W = (x: number, y: number, z: number) => new THREE.Vector3(LOC.x + x, y, LOC.z + z);
    this.f.fbB = true;
    this.phase = 'cutscene';
    this.setControl(false);
    this.daviCut(true);
    const threatWas = this.pauseThreat();
    await seq.wait(0.6);
    await this.memoryIn('12 DE SETEMBRO DE 1987 · INAUGURAÇÃO');
    const elias = this.show(this.elias, S.salaoCentro, -Math.PI * 0.6, 'celular');
    const who = { 'Elias (1987)': elias.root };
    cinema.move([LOC.x + 3.5, 1.5, LOC.z + 6.8], [LOC.x + 2.8, 1.5, LOC.z + 6.2], [S.salaoCentro.x, 1.4, S.salaoCentro.z], [S.salaoCentro.x - 0.5, 1.4, S.salaoCentro.z - 0.4], 6, { fov: 36 });
    await this.talk([['Elias (1987)', 'Vídeo Central, primeiro dia! Olha só esse movimento...']], who);
    await this.talk([['Elias (1987)', '...Tudo bem. Amanhã enche.']], who);
    // pelo visor da filmadora: alguém na seção de terror
    const eye = W(S.salaoCentro.x - LOC.x, 1.5, S.salaoCentro.z - LOC.z);
    this.extraCam.position.copy(eye);
    this.extraCam.lookAt(S.terror.x, 1.0, S.terror.z);
    this.placeEntity(S.terror.clone().add(new THREE.Vector3(-0.3, 0, -0.2)), eye);
    level.entity.visible = true;
    level.setEntityFrozen(true);
    this.cctvCam(this.extraCam, 'FILMADORA · REC ● · 12/09/87');
    this.staticAmt = 0.3;
    await seq.wait(2.6);
    this.film('flashback');
    level.entity.visible = false;
    elias.pose('neutro');
    cinema.cut([S.terror.x + 0.6, 1.4, S.terror.z + 1.4], [S.terror.x - 0.2, 1.1, S.terror.z - 0.3], { fov: 32 });
    await this.talk([['Elias (1987)', 'Moço? A loja ainda tá fechada...']], who);
    await seq.wait(1.2);
    elias.pose('celular');
    this.placeEntity(S.terror.clone().lerp(S.salaoCentro, 0.6), eye);
    level.entity.visible = true;
    this.cctvCam(this.extraCam, 'FILMADORA · REC ● · 12/09/87');
    this.extraCam.lookAt(S.terror.clone().lerp(S.salaoCentro, 0.6).setY(1.1));
    this.staticAmt = 0.6;
    audio.sting();
    await seq.wait(1.6);
    level.entity.visible = false;
    level.setEntityFrozen(false);
    // NOVEMBRO DE 1987: a sala de cópias
    this.film('flashback');
    this.g.hud.caption('NOVEMBRO DE 1987 · SALA DE CÓPIAS');
    this.show(this.elias, S.matrizFrente, Math.PI, 'pegando');
    cinema.move([LOC.x + 4.6, 1.6, LOC.z - 4.4], [LOC.x + 4.2, 1.5, LOC.z - 4.9], [S.matriz.x, 1.0, S.matriz.z], [S.matriz.x, 1.0, S.matriz.z], 9, { fov: 34 });
    await this.talk([
      ['Elias (1987)', 'Toda vez que eu gravo ele, ele fica mais forte na fita.'],
      ['Elias (1987)', 'Mas se eu copiar... cada cópia leva um pedaço.'],
      ['Elias (1987)', 'Cem cópias, cem pedaços. Ninguém aguenta ele inteiro. Ninguém precisa.'],
      ['Elias (1987)', 'Vendo como virgem. Gravam novela por cima, ele dorme lá embaixo.'],
    ], who);
    await this.memoryOut();
    await this.talk([
      ['Davi', 'Ele picou o Inquilino em cem fitas. Uma delas foi pro tio.'],
      ['Davi', 'E a matriz ainda tá aqui, copiando. Há trinta e nove anos.'],
    ]);
    this.endScene();
    this.resumeThreat(threatWas);
  }

  /** Tirar a matriz: os pedaços voltam pra ela. Ele fica inteiro. */
  private async ejectMatriz(): Promise<void> {
    const { hud, seq, audio, level, phone, cinema } = this.g;
    const S = this.loc.spots;
    this.f.matrizTirada = true;
    this.phase = 'cutscene';
    this.setControl(false);
    this.pauseThreat();
    const davi = this.daviCut(true);
    if (davi) { davi.place(S.matrizFrente.x, S.matrizFrente.z, Math.PI); davi.pose('pegando'); }
    this.film('film');
    cinema.cut([S.matriz.x + 0.7, 1.0, S.matriz.z + 0.5], [S.matriz.x, 0.82, S.matriz.z], { fov: 30 });
    await this.talk([['Davi', 'Desculpa, seu Elias. Alguém tem que segurar ele inteiro.']]);
    audio.click(1.0);
    await seq.wait(0.4);
    this.loc.hideProp('matriz');
    audio.staticBurst(1.2);
    this.staticAmt = 1;
    // todas as TVs mostram a mesma coisa por um instante... e apagam
    this.loc.setTvs('bars');
    await seq.wait(0.8);
    this.loc.setTvs('static');
    await seq.wait(0.6);
    this.loc.setPower(false);
    this.loc.setTvs('off');
    audio.sting();
    davi?.pose('neutro');
    cinema.cut([S.matrizFrente.x - 0.8, 1.55, S.matrizFrente.z + 0.9], [S.matrizFrente.x, 1.5, S.matrizFrente.z], { fov: 30 });
    await this.talk([
      ['Davi', '...A FITA 03 esfriou no meu bolso.'],
      ['Davi', 'Tá tudo numa fita só agora. Ele também.'],
    ]);
    // pela câmera do celular: ele na porta da sala de cópias. Maior.
    this.endScene();
    this.setControl(false, true);
    phone.select(0);
    phone.raise();
    phone.updateLiveCamera(this.g.camera);
    level.entity.scale.setScalar(1.22);
    this.placeEntity(new THREE.Vector3(LOC.x + 3.5, 0, LOC.z - 1.9), this.g.player.position);
    level.entity.visible = true;
    level.setEntityFrozen(true);
    await seq.wait(0.3);
    this.sms('inteiro.');
    await seq.wait(1.5);
    hud.say('Davi: A porta dos fundos... bateu. A da frente. A porta de aço tem manivela.', 4.5);
    this.loc.backDoor.close();
    audio.bang(this.loc.spots.portaFundos);
    this.loc.rebuildNav();
    this.setControl(true);
    this.checkpoint('fuga');
    this.startThreat('hunt');
    hud.setObjective(this.objective());
  }

  private async ending(): Promise<void> {
    const { hud, seq, audio, cinema, ext, level, body } = this.g;
    const S = this.loc.spots;
    this.f.portaAco = true;
    this.phase = 'end';
    this.threat = 'none';
    this.setControl(false);
    level.entity.visible = false;
    level.entity.scale.setScalar(1);
    level.setEntityFrozen(false);
    audio.setEntityBreath(null, 0);
    audio.setFear(0);
    this.fear = 0;
    clearProgress();

    // corre pro carro, na chuva
    const davi = this.daviCut(true);
    if (davi) davi.place(S.portaAcoFora.x, S.portaAcoFora.z, 0);
    this.film('film');
    cinema.watch([LOC.x + 4, 1.0, LOC.z + 17.5], davi?.root ?? ext.car, [0, 1.3, 0], { fov: 36, shake: 0.4 });
    await davi?.walkTo([[S.carro.x + 1.0, S.carro.z - 1.4], [S.carro.x + 0.5, S.carro.z - 0.9]], 3.2);
    audio.carDoor({ x: S.carro.x, y: 1, z: S.carro.z });
    if (davi) {
      ext.driverSeat.add(davi.root);
      davi.place(0, 0, 0);
      davi.pose('dirigindo', 100);
    }
    const tape = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.025, 0.1), new THREE.MeshStandardMaterial({ color: 0x101010 }));
    tape.position.set(-0.36, 0.6, -0.1);
    ext.car.add(tape);
    cinema.follow(ext.car, [-0.42, 1.18, 0.35], [0.36, 1.12, -0.12], { fov: 46, shake: 0.5 });
    audio.setPlayerBreath(0.9);
    await this.talk([['Davi', 'Uma fita só. Inteiro.']]);
    await seq.wait(1.2);
    // ele olha pra loja: a parede de TVs acesa, sem energia nenhuma
    cinema.cut([S.carro.x - 0.2, 1.2, S.carro.z - 0.3], [LOC.x + 3.4, 1.4, LOC.z + 0.6], { fov: 26, shake: 0.2 });
    this.loc.setTvs('static');
    await seq.wait(2.0);
    // pela TV: o tio e o Elias, parados no escuro, olhando pra câmera
    const W = (x: number, z: number) => new THREE.Vector3(LOC.x + x, 0, LOC.z + z);
    const tio = this.show(this.osvaldo, W(-1.0, 4.2), 0);
    const elias = this.show(this.elias, W(0.2, 4.4), 0);
    const glow = new THREE.PointLight(0xb0c8ff, 3, 4, 2);
    glow.position.copy(W(-0.4, 4.2).setY(1.5).add(new THREE.Vector3(0, 0, 1.2)));
    this.g.scene.add(glow);
    this.extraCam.position.copy(W(-0.4, 6.4).setY(1.55));
    this.extraCam.lookAt(W(-0.4, 4.3).setY(1.4));
    tio.lookTarget = this.extraCam.position.clone();
    elias.lookTarget = this.extraCam.position.clone();
    this.cctvCam(this.extraCam, 'TV 01 · MATRIZ');
    this.staticAmt = 0.5;
    await seq.wait(2.4);
    await this.talk([['', '(sem som, o tio mexe a boca) ...Davi.']]);
    this.staticAmt = 1;
    audio.staticBurst(0.5);
    await seq.wait(0.5);
    this.g.scene.remove(glow);
    this.hideActors();
    this.film('film');
    cinema.follow(ext.car, [-0.42, 1.18, 0.35], [0.36, 1.12, -0.12], { fov: 46, shake: 0.5 });
    this.sms('tira a gente daqui.');
    await seq.wait(2.4);
    audio.sting();
    hud.fade(1, 0.05);
    audio.setPlayerBreath(0);
    await seq.wait(1.4);
    ext.car.remove(tape);
    if (davi) body.root.add(davi.root);
    this.film(null);
    hud.showCine(true);
    hud.fade(0, 0.1);
    hud.setCineHint('ESPAÇO / CLIQUE avança');
    for (const line of OUTRO) {
      hud.cineText(line);
      await seq.waitLine(line.length / 26 + line.length / 11 + 2.5);
    }
    hud.cineText('FIM DO CAPÍTULO 2', true);
    await seq.waitLine(4);
    hud.cineText('CAPÍTULO 3\nA MATRIZ · EM BREVE');
    await seq.waitLine(4);
    hud.showCine(false);
    this.finish('FIM DO CAPÍTULO 2', 'obrigado por jogar · clique pra voltar ao menu', null);
  }

  private async die(): Promise<void> {
    if (this.phase === 'dead' || this.phase === 'end') return;
    const { audio, seq, level } = this.g;
    level.setEntityFrozen(false);
    this.phase = 'dead';
    this.threat = 'none';
    this.setControl(false);
    audio.sting();
    audio.setFear(0);
    audio.setEntityBreath(null, 0);
    this.staticAmt = 1;
    await seq.wait(1.2);
    const save = this.snapshot ?? this.saveData();
    save.notes = [...new Set([...save.notes, ...this.notes])];
    this.finish('SINAL PERDIDO', 'clique para voltar ao último checkpoint', save);
  }

  private finish(title: string, sub: string, save: Cap2Save | null): void {
    this.finished = true;
    document.exitPointerLock();
    this.g.hud.showEnd(title, sub, () => {
      if (save) {
        saveProgress(save);
        setAutoContinue(true);
      }
      const rw = document.getElementById('rewind');
      if (rw) rw.style.display = 'flex';
      this.g.audio.staticBurst(1.2);
      setTimeout(() => location.reload(), 1300);
    });
  }

  // ==========================================================================
  //  OBJETIVOS E INTERAÇÕES
  // ==========================================================================

  private objective(): string {
    const f = this.f;
    if (f.matrizTirada) return 'Saia pela porta de aço: gire a manivela (segure E) · vigie ele pelo celular';
    if (f.fbB) return 'Tire a matriz do aparelho';
    if (f.copiasAberta) return 'Veja o que a matriz está copiando (mesa da sala de cópias)';
    if (f.capa) return 'Abra a sala de cópias (teclado ao lado da porta, nos fundos)';
    if (f.livro) return 'Ache a fita "O INQUILINO" (prateleira de TERROR, embaixo, atrás das outras)';
    if (f.energia) return 'Procure alguma pista no balcão da loja';
    if (f.cadeado) return 'Religue a energia (quadro no escritório do Elias)';
    if (f.beco) return 'Entre pela porta dos fundos (cadeado)';
    return 'Ache um jeito de entrar (passagem do lado direito da loja)';
  }

  private setupInteractables(): void {
    const { hud, audio, inv } = this.g;
    const S = this.loc.spots;
    const f = () => this.f;
    const play = () => this.phase === 'play';
    const list = this.interactables;

    list.push({
      pos: S.portaAcoFora.clone().setY(1.2),
      label: () => 'porta de aço',
      enabled: () => play() && !f().cadeado && !f().shutterTry,
      use: () => {
        f().shutterTry = true;
        audio.bang(S.portaAcoFora);
        hud.say('Davi: Trancada por dentro. ...Deve ter entrada pelos fundos.', 3.5);
      },
    });
    list.push({
      pos: S.cacamba.clone().setY(0.9).add(new THREE.Vector3(1.0, 0, 0.4)),
      label: () => 'pegar o pé de cabra',
      enabled: () => play() && f().beco && !f().peDeCabra,
      use: () => {
        f().peDeCabra = true;
        audio.pickup();
        hud.say('Davi: Um pé de cabra. Serve pro cadeado, se as balas acabarem.', 3.5);
      },
    });
    list.push({
      pos: S.cadeado,
      label: () => (f().peDeCabra ? 'arrebentar o cadeado com o pé de cabra' : 'cadeado (atire nele ou ache algo pra forçar)'),
      enabled: () => play() && !f().cadeado,
      use: () => {
        if (f().peDeCabra) { audio.bang(S.cadeado); this.breakIn(); return; }
        hud.say('Davi: Cadeado novo. Numa loja fechada há 23 anos. ...O trinta e oito resolve.', 4);
      },
    });
    list.push({
      pos: S.quadro,
      label: () => 'ligar a energia',
      enabled: () => play() && f().cadeado && !f().energia,
      use: () => this.powerOn(),
    });
    list.push({
      pos: S.notaElias,
      label: () => 'ler o bilhete',
      enabled: () => play() && f().cadeado && !this.notes.has('notaElias'),
      use: () => { this.notes.add('notaElias'); f().notaElias = true; this.openNote('notaElias'); },
    });
    list.push({
      pos: S.livro,
      label: () => 'ler o livro de locação',
      enabled: () => play() && f().cadeado && !f().livro,
      use: () => {
        f().livro = true;
        this.notes.add('livro');
        this.loc.hideProp('livro');
        this.openNote('livro');
        this.afterNote = () => { if (!this.f.fbA) this.flashbackBalcao(); };
      },
    });
    list.push({
      pos: S.fitaInquilino,
      label: () => (f().livro ? 'procurar atrás das fitas' : 'fitas de terror'),
      enabled: () => play() && f().cadeado && !f().capa,
      use: () => {
        if (!f().livro) { hud.say('Davi: "A Noite do Espantalho", "Praia dos Mortos 2"... só fita velha.', 3.5); return; }
        f().capa = true;
        this.notes.add('capa');
        this.loc.hideProp('fitaInquilino');
        audio.pickup();
        this.openNote('capa');
      },
    });
    list.push({
      pos: S.teclado,
      label: () => (f().capa ? 'digitar 1-9-8-7' : 'teclado numérico'),
      enabled: () => play() && f().energia && !f().copiasAberta,
      use: async () => {
        if (!f().energia) return;
        if (!f().capa) { audio.click(1.6); hud.say('Davi: Quatro dígitos. Não sei a senha.', 3); return; }
        for (let i = 0; i < 4; i++) { audio.beep(S.teclado); await this.g.seq.wait(0.25); }
        f().copiasAberta = true;
        this.loc.copyDoor.open();
        audio.creak(S.teclado, 0.4);
        this.loc.rebuildNav();
        this.checkpoint('copias');
        hud.setObjective(this.objective());
        hud.say('Davi: ...Escuta isso. Todos os aparelhos gravando ao mesmo tempo.', 4);
      },
    });
    list.push({
      pos: S.matriz,
      label: () => (f().fbB ? 'tirar a matriz do aparelho' : 'ver o que a matriz está copiando'),
      enabled: () => play() && f().copiasAberta && !f().matrizTirada,
      use: () => (f().fbB ? this.ejectMatriz() : this.flashbackMatriz()),
    });
    list.push({
      pos: S.manivela,
      label: () => (f().matrizTirada ? 'girar a manivela (segure E)' : 'manivela da porta de aço'),
      enabled: () => play() && !f().portaAco,
      use: () => {
        if (!f().matrizTirada) hud.say(f().energia ? 'Davi: Ainda não. Eu vim aqui atrás de uma resposta.' : 'Davi: Pesada. Dá pra abrir por dentro, girando.', 3.5);
      },
    });
    inv.onSelectSound = () => audio.click(1.1);
  }

  /** Executado quando o leitor de bilhete fecha (ex.: o livro dispara o flashback). */
  private afterNote: (() => void) | null = null;

  private openNote(id: string, fromInv = false): void {
    const d = DOCS[id];
    this.noteOpen = true;
    this.noteFromInv = fromInv;
    this.overlayT = 0;
    this.g.inv.showReader({ title: d.title, text: d.text, comment: d.comment, panic: d.panic },
      fromInv ? 'E / CLIQUE voltar pro inventário' : 'E / CLIQUE fechar · guardado no inventário [TAB]');
    this.g.audio.click(0.5);
    if (!fromInv) this.setControl(false, true);
  }

  private closeNote(): void {
    this.noteOpen = false;
    this.g.inv.hideReader();
    if (!this.noteFromInv) {
      this.setControl(true);
      this.g.hud.setObjective(this.objective());
      const next = this.afterNote;
      this.afterNote = null;
      next?.();
    }
  }

  get overlayOpen(): boolean {
    return this.noteOpen || this.g.inv.isOpen;
  }

  private invItems(): InvItem[] {
    const { phone, weapon, inv, audio } = this.g;
    const items: InvItem[] = [];
    for (const id of ['notaElias', 'livro', 'capa']) {
      if (!this.notes.has(id)) continue;
      items.push({ id, icon: 'note', name: DOCS[id].title.split(' · ')[0], desc: DOCS[id].comment,
        action: { label: 'ler', enabled: true, run: () => this.openNote(id, true) } });
    }
    if (this.pilhas > 0) {
      const full = phone.battery >= 98;
      items.push({ id: 'pilha', icon: 'battery', name: 'PILHAS AA', count: this.pilhas,
        desc: `Do posto do seu Jair. +${CONFIG.batteryPickup}% de bateria.\nBateria agora: ${Math.round(phone.battery)}%.`,
        action: { label: full ? 'bateria cheia' : `usar (+${CONFIG.batteryPickup}%)`, enabled: !full, run: () => {
          this.pilhas--; phone.addBattery(CONFIG.batteryPickup); audio.pickup(); inv.refresh(this.invItems());
        } } });
    }
    items.push({ id: 'fita03', icon: 'tape', name: 'FITA 03',
      desc: this.f.matrizTirada
        ? 'Fria. Se colocar no aparelho agora, deve ser só chiado: o pedaço que tinha nela voltou pra matriz.'
        : 'Morna. O adesivo embaixo da etiqueta: "VÍDEO CENTRAL · SANTA RITA · CÓPIA".' });
    if (this.f.matrizTirada)
      items.push({ id: 'matriz', icon: 'tape', name: 'MATRIZ', desc: 'Pesada demais pra uma fita. Etiqueta de papel, letra do Elias: "MATRIZ". Ela não tem adesivo de cópia. Ela é a primeira.' });
    if (this.f.peDeCabra) items.push({ id: 'pe', icon: 'key', name: 'PÉ DE CABRA', desc: 'Achado do lado da caçamba do beco.' });
    items.push({ id: 'municao', icon: 'ammo', name: 'BALAS .38', count: weapon.reserve,
      desc: `Tambor: ${weapon.mag}/${CONFIG.magSize} · reserva: ${weapon.reserve}.\nUm tiro atordoa ele por alguns segundos.` });
    return items;
  }

  private openInventory(): void {
    this.overlayT = 0;
    this.setControl(false);
    this.g.hud.setPrompt(null);
    this.g.inv.open(this.invItems());
    this.g.audio.click(0.6);
  }

  updateOverlay(dt: number): void {
    const { input, inv } = this.g;
    this.overlayT += dt;
    if (this.overlayT < 0.15) return;
    const ok = input.wasPressed('KeyE') || input.wasPressed('Enter') || input.mouseClicked(0);
    if (this.noteOpen) {
      if (ok || input.wasPressed('Tab') || input.wasPressed('KeyI')) {
        const back = this.noteFromInv;
        this.closeNote();
        if (back) inv.refresh(this.invItems());
        this.overlayT = 0;
      }
      return;
    }
    if (input.wasPressed('Tab') || input.wasPressed('KeyI')) {
      inv.close();
      this.g.audio.click(0.5);
      this.setControl(true);
      return;
    }
    if (input.wasPressed('KeyA') || input.wasPressed('ArrowLeft')) inv.move(-1, 0);
    if (input.wasPressed('KeyD') || input.wasPressed('ArrowRight')) inv.move(1, 0);
    if (input.wasPressed('KeyW') || input.wasPressed('ArrowUp')) inv.move(0, -1);
    if (input.wasPressed('KeyS') || input.wasPressed('ArrowDown')) inv.move(0, 1);
    if (input.wheel) inv.move(input.wheel, 0);
    if (ok) inv.activate();
  }

  private updateInteraction(): void {
    const { camera, hud, input } = this.g;
    if (this.noteOpen || !this.playerControl) { hud.setPrompt(null); return; }
    camera.getWorldDirection(_fwd);
    let best: Interactable | null = null;
    let bestScore = -Infinity;
    for (const it of this.interactables) {
      if (!it.enabled()) continue;
      _v.copy(it.pos).sub(camera.position);
      const d = _v.length();
      if (d > TUNING.interactDist) continue;
      const dot = _v.normalize().dot(_fwd);
      if (dot < 0.8) continue;
      const score = dot - d * 0.1;
      if (score > bestScore) { bestScore = score; best = it; }
    }
    hud.setPrompt(best ? `[E] ${best.label()}` : null);
    // manivela: segurar E gira
    const atCrank = best?.pos === this.loc.spots.manivela && this.f.matrizTirada;
    if (atCrank && input.isDown('KeyE')) this.crank(this.dt);
    else if (best && input.wasPressed('KeyE')) best.use();
    else if (this.phase === 'play' && (input.wasPressed('Tab') || input.wasPressed('KeyI'))) this.openInventory();
  }

  private crank(dt: number): void {
    const { audio, hud } = this.g;
    this.cranking = Math.min(1, this.cranking + dt / TUNING.crankTime);
    this.loc.shutter.set(this.cranking);
    this.crankSoundT -= dt;
    if (this.crankSoundT <= 0) { this.crankSoundT = 0.28; audio.click(0.5 + this.cranking * 0.4); }
    hud.setPrompt(`[E] girando... ${Math.round(this.cranking * 100)}%`);
    if (this.cranking >= 1 && !this.f.portaAco) {
      this.loc.rebuildNav();
      hud.say('Davi: Abriu! Pro carro!', 2.5);
    }
  }

  private onRoomChange(now: string): void {
    const { hud } = this.g;
    if (now === 'beco' && !this.f.beco) {
      this.f.beco = true;
      hud.setObjective(this.objective());
      this.sms('liga a câmera, Davi.');
      setTimeout(() => hud.say('[F] levante o celular: a CAM 01 é a câmera do próprio celular.', 5), 1800);
    }
    if (now === 'escritorio' && !this.f.energia) hud.say('Davi: O escritório do seu Elias. Tem um quadro de luz ali.', 3.5);
    if (now === 'salao' && this.f.energia && !this.f.livro) hud.say('Davi: O livro de locação ainda tá em cima do balcão.', 3.5);
    if (now === 'rua' && this.f.matrizTirada && this.loc.shutter.progress >= 0.75 && !this.f.portaAco) this.ending();
  }

  // ==========================================================================
  //  O INQUILINO
  // ==========================================================================

  private startThreat(t: Threat): void {
    const { level } = this.g;
    this.threat = t;
    this.glitchT = t === 'hunt' ? 10 : 15;
    this.chaseBlend = 0;
    if (!level.entity.visible) {
      const p = this.farLurk();
      this.placeEntity(p, this.g.player.position);
      level.entity.visible = true;
    }
    if (t === 'hunt') level.entity.scale.setScalar(1.22);
  }

  private pauseThreat(): Threat {
    const was = this.threat;
    this.threat = 'none';
    this.g.level.entity.visible = false;
    this.g.audio.setEntityBreath(null, 0);
    this.g.audio.setFear(0);
    this.fear = 0;
    return was;
  }

  private resumeThreat(t: Threat): void {
    if (t !== 'none') {
      this.g.level.entity.visible = false;
      this.startThreat(t);
    }
  }

  private farLurk(): THREE.Vector3 {
    const p = this.g.player.position;
    let best = this.lurk[0];
    for (const s of this.lurk) if (s.distanceTo(p) > best.distanceTo(p)) best = s;
    return best.clone();
  }

  private placeEntity(pos: THREE.Vector3, look: THREE.Vector3): void {
    const e = this.g.level.entity;
    e.position.set(pos.x, 0, pos.z);
    e.lookAt(look.x, 0, look.z);
  }

  private camSees(cam: THREE.PerspectiveCamera): boolean {
    const { level } = this.g;
    cam.updateMatrixWorld();
    _m.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    _frustum.setFromProjectionMatrix(_m);
    _v.copy(level.entity.position);
    _v.y = 1.1;
    if (!_frustum.containsPoint(_v)) return false;
    _v2.copy(_v).sub(cam.position);
    const dist = _v2.length();
    if (dist > 22) return false;
    _ray.set(cam.position, _v2.normalize());
    _ray.far = Math.max(0.01, dist - 0.4);
    return _ray.intersectObjects(level.shootables, true).length === 0;
  }

  private seenByPhone(): boolean {
    const { phone } = this.g;
    if (!phone.working || phone.glitching || phone.raiseAmount < TUNING.phoneRaised) return false;
    if (phone.isLive) phone.updateLiveCamera(this.g.camera);
    return this.camSees(phone.activeCamera);
  }

  handleShot(ray: THREE.Ray, maxDist: number): boolean {
    const { level, hud, audio } = this.g;
    // cadeado: atirar abre
    if (!this.f.cadeado && this.loc.padlock.visible) {
      _box.setFromObject(this.loc.padlock).expandByScalar(0.06);
      const hit = ray.intersectBox(_box, _v);
      if (hit && ray.origin.distanceTo(hit) < maxDist) { this.breakIn(); return true; }
    }
    if (this.threat === 'none' || !level.entity.visible) return false;
    const p = level.entity.position;
    _box.min.set(p.x - 0.5, 0, p.z - 0.5);
    _box.max.set(p.x + 0.5, 1.9, p.z + 0.5);
    const hit = ray.intersectBox(_box, _v);
    if (!hit || ray.origin.distanceTo(hit) > maxDist) return false;
    this.placeEntity(this.farLurk(), this.g.player.position);
    this.stunT = TUNING.stun;
    this.staticAmt = 0.7;
    audio.staticBurst(0.5);
    audio.hurt();
    hud.say('Davi: Acertei... alguma coisa.', 2.5);
    return true;
  }

  private updateThreat(dt: number): void {
    const { level, player, audio, phone } = this.g;
    const e = level.entity;
    // a cada tanto a imagem chia e por meio segundo a câmera não segura ele
    this.glitchT -= dt;
    if (this.glitchT <= 0) {
      phone.glitch(0.6);
      const [a, b] = this.threat === 'hunt' ? TUNING.glitchHunt : TUNING.glitchStalk;
      this.glitchT = a + Math.random() * (b - a);
    }
    this.stunT = Math.max(0, this.stunT - dt);
    const frozen = this.stunT > 0 || this.seenByPhone();
    level.setEntityFrozen(frozen);
    this.chaseBlend = frozen ? 0 : Math.min(1, this.chaseBlend + dt / TUNING.rampUp);
    const dist = Math.hypot(e.position.x - player.position.x, e.position.z - player.position.z);
    // longe demais (ficou pra trás): reaparece num canto escuro mais perto
    if (dist > 20 && !frozen) {
      this.placeEntity(this.nearLurk(), player.position);
    }
    if (!frozen) {
      this.navT -= dt;
      if (this.navT <= 0) { this.navT = 0.3; this.loc.nav.computeFrom(player.position); }
      const speed = this.threat === 'hunt' ? TUNING.huntSpeed + TUNING.huntGain * this.chaseBlend : TUNING.stalkSpeed;
      const step = speed * (0.2 + 0.8 * this.chaseBlend * this.chaseBlend) * dt;
      if (dist < 1.2 || !this.loc.nav.step(e.position, _v2)) _v2.set(player.position.x, 0, player.position.z);
      _v2.sub(e.position);
      _v2.y = 0;
      const len = _v2.length();
      if (len > 0.001) e.position.addScaledVector(_v2, Math.min(step, len) / len);
      e.lookAt(player.position.x, 0, player.position.z);
    }
    this.fear = THREE.MathUtils.clamp(1 - dist / 7, 0, 1);
    audio.setFear(this.fear);
    const moved = e.position.distanceTo(this.lastEntity);
    this.lastEntity.copy(e.position);
    if (moved < 0.5) this.stepDist += moved;
    if (this.stepDist > 0.85) { this.stepDist = 0; audio.heavyStep({ x: e.position.x, y: 0, z: e.position.z }); }
    audio.setEntityBreath({ x: e.position.x, y: 1.3, z: e.position.z }, THREE.MathUtils.clamp(1 - dist / 12, 0, 1));
    if (this.fear > 0.3) {
      this.heartbeatT -= dt;
      if (this.heartbeatT <= 0) { audio.heartbeat(); this.heartbeatT = THREE.MathUtils.lerp(1.1, 0.4, this.fear); }
    }
    // detector de movimento das câmeras da loja
    this.motionT -= dt;
    if (this.motionT <= 0) {
      this.motionT = 0.25;
      phone.motion = phone.cameras.map((c, i) => i !== phone.liveIndex && phone.working && this.camSees(c));
    }
    if (dist < TUNING.killDist && !frozen) this.die();
  }

  private nearLurk(): THREE.Vector3 {
    const p = this.g.player.position;
    let best = this.lurk[0];
    let bd = Infinity;
    for (const s of this.lurk) {
      const d = s.distanceTo(p);
      if (d > 7 && d < bd) { bd = d; best = s; }
    }
    return best.clone();
  }

  // ==========================================================================

  private dt = 1 / 60;

  update(dt: number): void {
    const { player, hud, phone } = this.g;
    this.dt = dt;
    this.time += dt;
    this.staticAmt = Math.max(0, this.staticAmt - dt * 2.2);
    this.flash = Math.max(0, this.flash - dt * 1.6);
    this.letterbox += (this.letterTarget - this.letterbox) * Math.min(1, dt * 3);
    this.g.cinema.update(dt);
    this.updateCar(dt);
    for (const a of [this.elias, this.osvaldo]) if (a.root.visible) a.update(dt);
    this.loc.update(dt, this.time, player.position);
    phone.updateLiveCamera(this.g.camera);
    if (this.phase === 'cutscene' && !hud.cineVisible && (this.g.input.wasPressed('Space') || this.g.input.mouseClicked(0))) this.g.seq.advance();
    if (this.phase !== 'play') return;

    // neblina: chuva lá fora, poeira lá dentro
    const inside = this.loc.inside(player.position);
    this.g.audio.rain(true, inside);
    const fog = this.g.scene.fog as THREE.FogExp2;
    fog.density += ((inside ? 0.07 : 0.05) - fog.density) * Math.min(1, dt * 2);

    const room = this.loc.room(player.position);
    if (room !== this.room) {
      this.room = room;
      this.onRoomChange(room);
    }
    // primeira vez que ergue o celular no beco: ele está ali
    if (this.f.beco && !this.f.liveDica && phone.raiseAmount > 0.8 && phone.isLive && room === 'beco') this.firstSighting();
    if (this.threat !== 'none') this.updateThreat(dt);
    // manivela: soltou o E, para de girar (e a porta desce um pouco)
    if (this.f.matrizTirada && !this.g.input.isDown('KeyE') && this.cranking > 0 && this.cranking < 1) {
      this.cranking = Math.max(0, this.cranking - dt * 0.05);
      this.loc.shutter.set(this.cranking);
    }
    this.updateInteraction();
  }
}
