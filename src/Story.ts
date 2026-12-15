import * as THREE from 'three';
import { CONFIG } from './config';
import { roomOf, syncMannequinCollider, type Level, type Mannequin, type RoomName } from './Level';
import type { Player } from './Player';
import type { Weapon } from './Weapon';
import type { Phone } from './Phone';
import type { Hud } from './Hud';
import type { AudioFx } from './AudioFx';
import type { Input } from './Input';
import type { Sequencer } from './Sequencer';
import type { PlayerBody } from './PlayerBody';
import { saveProgress, clearProgress, setAutoContinue, unlockChapter } from './Settings';
import type { Inventory, InvItem } from './Inventory';
import type { Cinema } from './Cinema';
import { HumanActor, phoneProp, flashlightProp } from './Actors';
import { POSTO, ROAD_Z, type Exterior } from './Exterior';
import { LAYERS } from './layers';
import type { ViewMode } from './PostFX';

// ============================================================================
//  CAPÍTULO 1: A CASA DO TIO
//  Todos os textos e números da fase ficam aqui em cima.
// ============================================================================

const INTRO = [
  '31 DE OUTUBRO DE 2026 · 01:52',
  'Faz 28 anos que Osvaldo Ramos sumiu de dentro da própria casa.\nA porta estava trancada por dentro. As câmeras estavam gravando.',
  'Semana passada a justiça declarou ele morto.\nA casa ficou pro único parente: o sobrinho, Davi.',
  'Davi passou uma semana naquela casa em outubro de 1998.\nTinha sete anos. Quase não lembra de nada.',
  'Só lembra do tio colocando ele no ônibus, chorando, na véspera do Dia das Bruxas.\nE dizendo: "não volta aqui."',
];

const NOTES: Record<string, string> = {
  bilhete1: `12/10/98

Terceira noite seguida que eu acordo e a geladeira tá aberta.
As cadeiras mudam de lugar. O boneco da cozinha tava virado pra parede quando eu fui deitar. De manhã tava olhando pra porta.

Amanhã vem o técnico instalar as câmeras.

A chave do escritório fica aqui na mesa. NÃO TIRA DAQUI.`,

  bilhete2: `20/10/98

As câmeras pegaram ele. Na gravação ele tá parado no meio da sala, olhando pro teto. Pros meus olhos, não tinha nada lá.

Descobri uma coisa: ENQUANTO A CÂMERA OLHA PRA ELE, ELE NÃO SE MEXE. Fica duro feito foto.
Mas a imagem chia de vez em quando. E quando chia...

Os bonecos são diferentes. Esses só andam quando a gente NÃO está olhando pra eles.

Tranquei a chave do porão na gaveta do criado-mudo, no quarto.
Código: 3110.`,

  bilhete3: `25/10/98

Eu chamo ele de Inquilino. Não paga aluguel e não vai embora.

De noite ele fica no quarto do Davi. Em pé, do lado da cama. A câmera mostra.

Comprei os manequins achando que ele ia preferir a companhia deles.
Errei. Agora eles são dele.

Na sexta o menino volta pra casa da mãe. Não posso deixar ele aqui nem mais uma noite.`,

  bilhete4: `28/10/98

Não fica muito tempo na frente do espelho.

Na câmera do banheiro ele aparece atrás de mim.
Cada noite um pouco mais perto.`,

  bilhete5: `31/10/98 — 02:58

Vou gravar a noite inteira. FITA 03.
Comprei dois galões no posto. Tentei queimar a fita lá mesmo, no chão da bomba. Duas vezes. NÃO PEGA FOGO.
Vou levar ela pra longe daqui. Se ele vier junto, que venha.

Se ele aparecer na porta da frente, NÃO sai por ela. Sai pelos fundos, pela cozinha.
A chave dos fundos fica na mesa do escritório.

Se alguém achar esta fita: não assiste. Queima.`,
};
const NOTE_ORDER = ['bilhete1', 'bilhete2', 'bilhete3', 'bilhete4', 'bilhete5'];

/** Comentário do Davi embaixo da transcrição + quanto a letra do tio treme. */
const NOTE_META: Record<string, { title: string; comment: string; panic: number }> = {
  bilhete1: { title: 'BILHETE 1 · MESA DA SALA', panic: 0.12,
    comment: 'O tio nunca foi de inventar história. Geladeira aberta, cadeira trocando de lugar... e mesmo assim ele continuou morando aqui. A chave do escritório deveria estar na mesa. Não está.' },
  bilhete2: { title: 'BILHETE 2 · ESCRITÓRIO', panic: 0.28,
    comment: 'Câmera olhando: ele trava. Chiou: ele anda. Com os bonecos é o contrário, tenho que olhar com meus próprios olhos. Gaveta do criado-mudo, código 3110.' },
  bilhete3: { title: 'BILHETE 3 · QUARTO', panic: 0.42,
    comment: 'No quarto do Davi. No MEU quarto. Ele ficava do lado da minha cama e eu nunca vi. Ninguém dá nome pra uma coisa que vai embora.' },
  bilhete4: { title: 'BILHETE 4 · BANHEIRO', panic: 0.62,
    comment: 'Eu passei na frente daquele espelho quando entrei. Não vou pensar nisso.' },
  bilhete5: { title: 'BILHETE 5 · PORÃO', panic: 0.95,
    comment: '02:58. A mão dele tremendo no papel. Os galões do seu Jair... ele tentou queimar e a fita não pegou fogo. Saída pelos fundos, pela cozinha; a chave tá na mesa do escritório.' },
};

/** Mensagem da secretária eletrônica: [quem fala, texto, segundos] */
const MACHINE: [string, string, number][] = [
  ['SECRETÁRIA', 'Uma mensagem nova. Sábado, trinta e um de outubro, uma e quarenta da manhã.', 4.5],
  ['Tio Osvaldo', 'É o Osvaldo. Tô ligando do orelhão do posto... pra minha própria casa. Olha só.', 5],
  ['Tio Osvaldo', 'Se for o Davi ouvindo isso: o tio não te mandou embora de castigo. Foi o contrário.', 5.5],
  ['Tio Osvaldo', 'Tirei a chave do escritório da sala. Tá na mesa da cozinha. Ele mexe em tudo que fica na sala.', 6],
  ['Tio Osvaldo', '(chiado) ...Tem alguém parado na beira da estrada. Olhando pro orelhão.', 5],
  ['Tio Osvaldo', 'Eu tenho que ir.', 2.5],
  ['SECRETÁRIA', 'Fim das mensagens.', 2],
];

const OUTRO = [
  'A FITA 03 não pega fogo.',
  'Ele não aparece no espelho, nem na janela, nem pros olhos de ninguém.\nSó na tela.',
  'O Davi não voltou pra casa da mãe.\nDormiu no carro, com a câmera do celular ligada apontando pro banco de trás.',
  'De manhã, foi atrás da única pista que tinha:\num adesivo velho embaixo da etiqueta da fita.',
];

/** Tom da voz sintetizada de cada personagem. */
const VOICE: Record<string, number> = {
  'Davi': 1.0, 'Tio Osvaldo': 0.82, 'Davi (7 anos)': 1.55, 'Seu Jair': 0.78, 'Mãe (mensagem de voz)': 1.22, 'Voz no orelhão': 0.6,
};

/** Tempo que cada frase de cinema fica na tela: digitação + leitura calma + respiro. */
function readTime(line: string): number {
  return line.length / 26 + line.length / 11 + 2.5;
}

const TUNING = {
  entitySpeed: 0.95,         // m/s no começo da fuga (bicho pesado: lento, mas não para)
  entitySpeedGain: 0.35,     // quanto acelera em 60s de fuga
  guardSpeed: 0.75,          // velocidade dele no quarto
  entityRampUp: 1.6,         // segundos pra pegar embalo depois que a câmera solta
  entityKillDist: 0.95,      // ele é grande: pega de mais longe
  entityStun: 2.5,           // segundos parado depois de levar tiro
  glitchEvery: [11, 18],      // intervalo (s) entre chiados do celular quando ele está ativo
  mannequinSpeed: 2.2,
  mannequinHitDist: 0.85,
  playerHealth: 3,
  interactDist: 2.0,
  phoneRaisedToFreeze: 0.7,
};

const v3 = (x: number, z: number) => new THREE.Vector3(x, 0, z);
const list = <T>(arr: T[], item: T) => arr.push(item);
const SPAWNS: Record<Checkpoint, { pos: THREE.Vector3; yaw: number }> = {
  inicio: { pos: v3(0, 10.2), yaw: 0 },
  casa: { pos: v3(0, 10.2), yaw: 0 },
  energia: { pos: v3(-8.2, -1.0), yaw: -Math.PI / 2 },
  sistema: { pos: v3(6.5, 4.6), yaw: 0 },
  quarto: { pos: v3(-3.5, -1), yaw: Math.PI / 2 },
  fuga: { pos: v3(-5.5, -5.8), yaw: Math.PI },
  fugaChave: { pos: v3(6.5, 5.2), yaw: 0 },
};
/** Munição mínima ao voltar de um checkpoint (pra ninguém ficar travado sem bala). */
const MIN_AMMO_ON_RESPAWN = 12;
const GUARD_SPOT = v3(6.0, -5.8);
const GUARD_STUN = [v3(8.3, -3.4), v3(3.2, -9.3), v3(8.2, -9.4)];
const HUNT_START = v3(0, 6.6);
const HUNT_STUN = [v3(2.8, 6.8), v3(8.3, 1.0), v3(8.0, -9.2), v3(-2.0, -3.0), v3(-8.3, -11.3), v3(5.0, -1.0)];
const SALA_MANNEQUIN_SPOTS = [v3(2.6, 5.6), v3(-3.0, 1.4), v3(1.7, 7.2), v3(-2.8, 6.2)];
/** Onde ele "aparece" em cada câmera durante a exploração (mesma ordem das câmeras). */
const PEEK_SPOTS = [v3(-1.5, 1.8), v3(-7.5, 6.0), v3(-4.0, -1.0), v3(6.5, 5.5), v3(6.0, -5.8), v3(-1.6, -4.2), v3(-6.5, -5.0)];

// ============================================================================

type Checkpoint = 'inicio' | 'casa' | 'energia' | 'sistema' | 'quarto' | 'fuga' | 'fugaChave';
type Threat = 'none' | 'guard' | 'hunt';

function freshFlags() {
  return {
    frenteAberta: false,
    salaEntrou: false,
    chaveEscritorio: false,
    escritorioAberto: false,
    sistema: false,
    chavePorao: false,
    poraoAberto: false,
    poraoEntrou: false,
    fita: false,
    chaveFundos: false,
    cozinhaSusto: false,
    corredorSusto: false,
    banheiroSusto: false,
    quartoDica: false,
    secretariaOuvida: false,
    fita02Vista: false,
    reciboLido: false,
    // posto
    abasteceu: false,
    falouJair: false,
    pilhasPosto: false,
    cafe: false,
    banheiroPosto: false,
    jairChamou: false,
    monitorPosto: false,
    orelhao: false,
    chegou: false,
    // casa
    quadroVisto: false,
    fusivel: false,
    energia: false,
    arma: false,
    fb1: false,
    fb2: false,
    fb3: false,
    fb4: false,
    fb5: false,
  };
}
type Flags = ReturnType<typeof freshFlags>;

/** Foto completa do estado no momento do checkpoint. */
export interface SaveData {
  cp: Checkpoint;
  flags: Flags;
  notes: string[];
  picked: string[];
  ammo: [number, number];
  battery?: number;
  pilhas?: number;
  mannequins: { name: string; x: number; z: number; ry: number; health: number }[];
}

export interface GameCtx {
  camera: THREE.PerspectiveCamera;
  player: Player;
  weapon: Weapon;
  phone: Phone;
  body: PlayerBody;
  level: Level;
  hud: Hud;
  audio: AudioFx;
  input: Input;
  seq: Sequencer;
  inv: Inventory;
  scene: THREE.Scene;
  cinema: Cinema;
  ext: Exterior;
}

interface Interactable {
  pos: THREE.Vector3;
  label: () => string;
  enabled: () => boolean;
  use: () => void;
}

const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _frustum = new THREE.Frustum();
const _ray = new THREE.Raycaster();
const _box = new THREE.Box3();

export class Story {
  playerControl = false;
  cctvView: THREE.PerspectiveCamera | null = null;
  finished = false;
  staticAmt = 0;
  fear = 0;

  private phase: 'waiting' | 'intro' | 'play' | 'cutscene' | 'end' | 'dead' = 'waiting';
  private threat: Threat = 'none';
  private f: Flags = freshFlags();
  private notesRead = new Set<string>();
  private picked = new Set<string>();
  private checkpoint: Checkpoint = 'inicio';
  /** Estado salvo no último checkpoint — é pra cá que a morte volta. */
  private snapshot: SaveData | null = null;
  private room: RoomName = 'fora';
  private interactables: Interactable[] = [];
  private noteOpen = false;
  private health = TUNING.playerHealth;
  private stunT = 0;
  private huntTime = 0;
  private heartbeatT = 0;
  private glitchT = 8;
  private navT = 0;
  private banheiroPending = false;
  private time = 0;
  private radioOn = false;
  private radioT = 0;
  private directorT = 30;
  private entityStepDist = 0;
  private lastEntityPos = new THREE.Vector3();
  private hurtLevel = 0;
  private lowBatteryHint = false;
  private motionT = 0;
  private chaseBlend = 0;
  private pilhas = 0;
  private noteFromInv = false;
  private overlayT = 0;
  private busy = false;
  /** Como a tela está sendo mostrada quando não é o olho do Davi. */
  viewMode: ViewMode = 'cctv';
  /** faixas pretas (0..1) e clarão de transição (0..1) */
  letterbox = 0;
  flash = 0;
  private letterTarget = 0;
  hasGun = false;
  private flashWas = false;
  private beepT = 3;
  private mannequinVis: boolean[] = [];
  private shovePos = new Map<string, THREE.Vector3>();
  private osvaldo!: HumanActor;
  private kid!: HumanActor;
  private jair!: HumanActor;
  private carPath: THREE.Vector3[] = [];
  private carSpeed = 0;
  private carPathDone: (() => void) | null = null;
  private carCam = new THREE.PerspectiveCamera(75, 16 / 9, 0.05, 30); // cena tocando (secretária, fita) — sem sustos aleatórios

  constructor(private g: GameCtx) {
    // atores das cutscenes (ficam escondidos até entrar em cena)
    const actor = (name: string) => {
      const a = new HumanActor(name);
      a.root.visible = false;
      g.scene.add(a.root);
      return a;
    };
    this.osvaldo = actor('osvaldo');
    this.kid = actor('daviCrianca');
    this.jair = actor('jair');
    this.carCam.layers.enable(LAYERS.ONLY_CAMERAS);
    g.ext.postoCam.layers.enable(LAYERS.ONLY_CAMERAS);
    this.setupInteractables();
    this.setupPostoInteractables();
    this.setupHouseExtras();
    g.phone.onCameraChange = (i) => this.onCamSwitch(i);
    g.phone.online = false;
    g.level.props.chavePorao.visible = false; // está dentro da gaveta
  }

  // ==========================================================================
  //  INÍCIO / CHECKPOINTS
  // ==========================================================================

  start(save: SaveData | null): void {
    if (!save) {
      this.introPosto();
      return;
    }
    this.checkpoint = save.cp;
    this.snapshot = save;
    this.f = { ...freshFlags(), ...save.flags };
    if ((save.flags as Partial<Flags>).chegou === undefined) {
      // save da versão antiga (sem posto/energia/revólver): considera tudo isso já feito
      Object.assign(this.f, { chegou: true, energia: true, quadroVisto: true, fusivel: true, arma: true, fb1: true, fb2: true, fb3: true, fb4: true, fb5: true });
    }
    save.notes.forEach((n) => this.notesRead.add(n));
    save.picked.forEach((p) => this.picked.add(p));
    this.applyWorldState(save.mannequins?.length > 0);
    this.restoreMannequins(save.mannequins ?? []);
    const [mag0, reserve] = save.ammo ?? [6, 6];
    const mag = Math.min(mag0, CONFIG.magSize);
    if (this.f.arma || CONFIG.startWithGun) this.g.weapon.setAmmo(mag, Math.max(reserve, MIN_AMMO_ON_RESPAWN - mag));
    else this.g.weapon.setAmmo(0, reserve); // sem arma ainda: só as balas que já achou
    this.g.phone.battery = Math.max(save.battery ?? 100, 40);
    this.pilhas = save.pilhas ?? 0;
    const sp = SPAWNS[save.cp];
    this.g.player.spawn(sp.pos, sp.yaw);
    if (CONFIG.startWithGun) this.f.arma = true;
    this.setGun(this.f.arma);
    this.parkCarAtHouse();
    this.staticAmt = 1;
    this.beginPlay();
    this.g.hud.setObjective(this.currentObjective());
    if (save.cp === 'fuga' || save.cp === 'fugaChave') this.startHunt();
  }

  private saveCheckpoint(cp: Checkpoint): void {
    this.checkpoint = cp;
    this.snapshot = this.saveData();
    saveProgress(this.snapshot);
    this.g.hud.toast('● CHECKPOINT');
  }

  private saveData(): SaveData {
    const { weapon, level } = this.g;
    return {
      cp: this.checkpoint,
      flags: { ...this.f },
      notes: [...this.notesRead],
      picked: [...this.picked],
      ammo: [weapon.mag, weapon.reserve],
      battery: this.g.phone.battery,
      pilhas: this.pilhas,
      mannequins: level.mannequins.map((m) => ({
        name: m.name,
        x: m.holder.position.x,
        z: m.holder.position.z,
        ry: m.holder.rotation.y,
        health: m.health,
      })),
    };
  }

  /** Coloca cada manequim onde estava no checkpoint (os derrubados continuam no chão). */
  private restoreMannequins(list: SaveData['mannequins']): void {
    for (const s of list) {
      const m = this.mannequin(s.name);
      if (!m) continue;
      m.holder.position.set(s.x, 0, s.z);
      m.holder.rotation.y = s.ry;
      m.health = s.health;
      if (s.health <= 0) {
        m.fallT = 1;
        m.pivot.rotation.x = -Math.PI / 2;
        m.collider.makeEmpty();
      } else {
        syncMannequinCollider(m);
      }
    }
  }

  /** Recria o estado do mundo a partir das flags (ao carregar um checkpoint). */
  private applyWorldState(hasMannequinData = false): void {
    const { level } = this.g;
    this.g.ext.setZone('casa');
    level.setMode(this.f.energia ? 'normal' : 'blackout');
    if (this.f.quadroVisto) level.props.quadro.userData.open?.();
    if (this.f.fusivel) level.props.fusivel.visible = false;
    if (this.f.arma) level.props.revolver.visible = false;
    if (this.f.frenteAberta && !this.f.fita) level.doors.frente.open(true);
    if (this.f.escritorioAberto) level.doors.escritorio.open(true);
    if (this.f.poraoAberto) level.doors.porao.open(true);
    if (this.f.sistema) this.systemOn();
    if (this.f.cozinhaSusto) level.breakLamp('cozinha');
    if (this.f.fita) {
      level.setPower(false);
      if (!hasMannequinData) this.relocateMannequinsForHunt();
    }
    for (const id of this.picked) if (level.props[id]) level.props[id].visible = false;
    for (const id of this.notesRead) if (level.props[id]) level.props[id].visible = false;
    level.rebuildNav();
  }

  skip(): void {
    if (this.phase === 'intro') this.g.seq.skip();
  }

  // ==========================================================================
  //  CUTSCENES
  // ==========================================================================

  // ==========================================================================
  //  CINEMA: planos, atores, falas
  // ==========================================================================

  /** Liga/desliga a câmera de cinema. 'flashback' = 1998 (âmbar, película). */
  private film(mode: 'film' | 'flashback' | null): void {
    const { hud, body, cinema } = this.g;
    if (mode) {
      if (this.cctvView !== cinema.camera) this.flashWas = this.g.phone.flashlight;
      this.g.phone.setFlashlight(false); // a lanterna fica com o jogador, não acende no plano de cinema
      cinema.setFill(mode === 'flashback' ? 3.2 : 2.2);
      this.cctvView = cinema.camera;
      this.viewMode = mode;
      this.letterTarget = 1;
      hud.showCctv(null);
      hud.setFilm(true);
      body.setFilm(true);
    } else {
      cinema.setFill(0);
      if (this.cctvView === cinema.camera && this.flashWas) this.g.phone.setFlashlight(true);
      this.flashWas = false;
      this.cctvView = null;
      this.viewMode = 'cctv';
      this.letterTarget = 0;
      hud.setFilm(false);
      hud.caption(null);
      body.setFilm(false);
    }
  }

  /** Mostra uma câmera qualquer como câmera de segurança (posto, celular no carro...). */
  private cctvCam(cam: THREE.PerspectiveCamera, label: string): void {
    this.g.cinema.setFill(0);
    this.cctvView = cam;
    this.viewMode = 'cctv';
    this.letterTarget = 0;
    this.g.hud.setFilm(false);
    this.g.hud.showCctv(label);
  }

  /** O Davi vira ator: sai das mãos do jogador e passa a ser posicionado pela cena. */
  private daviCut(on: boolean): HumanActor | null {
    const { body } = this.g;
    const a = body.actor;
    body.cutscene = on;
    if (!a) return null;
    if (on) {
      body.root.position.set(0, 0, 0);
      body.root.rotation.set(0, 0, 0);
      a.external = false;
      a.speed = 0;
      a.place(this.g.player.position.x, this.g.player.position.z, this.g.player.yaw + Math.PI);
    } else {
      body.root.add(a.root);
      a.place(0, 0, 0);
      a.external = true;
      a.lookTarget = null;
      a.holdIn('L', phoneProp());
      a.holdIn('R', null);
      body.gunHeld = null; // o revólver volta pra mão no próximo quadro
    }
    return a;
  }

  private show(a: HumanActor, x: number, z: number, yaw: number, pose: string = 'neutro'): HumanActor {
    a.root.visible = true;
    a.place(x, z, yaw);
    a.pose(pose as never, 100);
    a.lookTarget = null;
    return a;
  }

  private hideActors(): void {
    for (const a of [this.osvaldo, this.kid]) {
      a.root.visible = false;
      a.lookTarget = null;
      a.holdIn('L', null);
      a.holdIn('R', null);
    }
  }

  /** Falas em sequência. ESPAÇO pula pra próxima. */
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

  /** Clarão + troca pra 1998. */
  private async memoryIn(caption: string, hideMannequins = false): Promise<void> {
    const { level, hud, audio, seq, body } = this.g;
    this.flash = 1;
    audio.duck(60, 0.15);
    audio.staticBurst(0.25);
    level.setMode('memoria');
    level.entity.visible = false;
    body.root.visible = false;
    this.mannequinVis = level.mannequins.map((m) => m.holder.visible);
    if (hideMannequins) for (const m of level.mannequins) m.holder.visible = false;
    this.film('flashback');
    hud.caption(caption);
    await seq.wait(0.3);
  }

  private async memoryOut(): Promise<void> {
    const { level, seq, audio, body } = this.g;
    this.flash = 1;
    audio.staticBurst(0.3);
    audio.duck(0.1, 1);
    level.setMode(this.f.energia ? 'normal' : 'blackout');
    // cada manequim volta exatamente como estava antes da lembrança
    level.mannequins.forEach((m, i) => { m.holder.visible = this.mannequinVis[i] ?? m.holder.visible; });
    this.hideActors();
    body.root.visible = true;
    this.film('film');
    this.g.hud.caption(null);
    await seq.wait(0.3);
  }

  /** Volta pro jogo depois de uma cena. */
  private endScene(): void {
    const { player, body } = this.g;
    const a = body.actor;
    if (a && body.cutscene) {
      // o jogador continua de onde o Davi-ator parou
      player.spawn(a.root.position.clone().setY(0), a.root.rotation.y + Math.PI);
    }
    this.daviCut(false);
    this.film(null);
    this.hideActors();
    this.g.hud.caption(null);
    this.phase = 'play';
    this.setControl(true);
  }

  // --- carro ---------------------------------------------------------------

  private driveCar(points: [number, number][], speed: number): Promise<void> {
    this.carPath = points.map(([x, z]) => new THREE.Vector3(x, 0, z));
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
      if (!this.carPath.length) { this.carPathDone?.(); this.carPathDone = null; }
    } else {
      car.position.x += (dx / d) * step;
      car.position.z += (dz / d) * step;
      const yaw = Math.atan2(dx, dz);
      let dy = yaw - car.rotation.y;
      dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      car.rotation.y += dy * Math.min(1, dt * 5);
    }
    this.g.audio.engine({ x: car.position.x, y: 0.6, z: car.position.z }, 1 + this.carSpeed * 0.06);
  }

  private parkCarAtHouse(): void {
    const car = this.g.ext.car;
    car.position.set(1.8, 0, 15.2);
    car.rotation.y = Math.PI;
    this.g.ext.setHeadlights(true);
  }

  // ==========================================================================
  //  PARTE 1: POSTO SANTA RITA (jogável)
  // ==========================================================================

  private async introPosto(): Promise<void> {
    const { hud, seq, audio, ext, cinema } = this.g;
    this.phase = 'intro';
    this.setControl(false);
    if (CONFIG.startWithGun) this.f.arma = true;
    this.setGun(this.f.arma);
    // o Davi começa sem nenhuma bala; as seis vêm no tambor do revólver
    this.g.weapon.setAmmo(this.f.arma ? CONFIG.magSize : 0, this.f.arma ? 6 : 0);
    if (this.f.arma) this.g.level.props.revolver.visible = false;
    ext.setZone('posto');
    ext.setMonitor('normal');
    this.show(this.jair, ext.spots.jair.x, ext.spots.jair.z, Math.PI, 'apoiadoBalcao');
    hud.showCine(true);
    hud.setCineHint('ESPAÇO / CLIQUE avança · ENTER pula a intro');
    for (const line of INTRO) {
      hud.cineText(line);
      await seq.waitLine(readTime(line));
    }
    hud.cineText('FITA 03', true);
    await seq.waitLine(3.2);
    hud.cineText('');

    // o carro chega no posto
    const P = POSTO;
    const car = ext.car;
    car.position.set(P.x + 30, 0, ROAD_Z - 1.6);
    car.rotation.y = -Math.PI / 2;
    ext.setHeadlights(true);
    hud.showCine(false);
    this.film('film');
    hud.caption('POSTO SANTA RITA · 01:52');
    cinema.watch([P.x - 11, 0.5, P.z - 11.5], car, [0, 0.8, 0], { fov: 34, shake: 0.25 });
    await this.driveCar([[P.x + 10, ROAD_Z - 1.6], [P.x + 4, P.z - 6.2], [P.x - 3, P.z - 6.2]], 7);
    audio.engine(null);
    await seq.wait(0.8);
    seq.endSkip();

    // Davi sai do carro
    const davi = this.daviCut(true);
    audio.carDoor({ x: P.x - 3, y: 1, z: P.z - 5.3 });
    if (davi) {
      davi.place(P.x - 3.2, P.z - 5.2, 0);
      davi.root.visible = true;
      cinema.move([P.x - 7.5, 1.4, P.z - 1.8], [P.x - 6.5, 1.5, P.z - 2.6], [P.x - 3, 1.5, P.z - 5], [P.x - 3, 1.6, P.z - 4.8], 6, { fov: 32 });
      await davi.walkTo([[P.x - 2.6, P.z - 4.9]], 1.0);
      davi.lookTarget = new THREE.Vector3(P.x, 4.5, P.z - 4);
    }
    await this.talk([
      ['Davi', 'Seis horas de estrada. Mais uma e eu chego.'],
      ['Davi', '...Tá parecendo cidade fantasma.'],
    ]);
    this.endScene();
    hud.setObjective('Abasteça o carro');
    hud.say('[WASD] andar · [MOUSE] olhar · [E] interagir · [T] lanterna · [F] celular · [TAB] inventário', 7);
  }

  private setupPostoInteractables(): void {
    const { ext, hud, audio, seq } = this.g;
    const f = () => this.f;
    const S = ext.spots;
    const atPosto = () => !this.f.chegou && this.phase === 'play';
    const list = this.interactables;

    list.push({
      pos: S.tanque,
      label: () => 'abastecer',
      enabled: () => atPosto() && !f().abasteceu,
      use: async () => {
        this.setControl(false, true);
        audio.click(0.8);
        audio.fuel(3.5, S.bomba);
        hud.say('(abastecendo...)', 3.4);
        await seq.wait(3.6);
        audio.click(1.1);
        f().abasteceu = true;
        this.setControl(true);
        hud.say('Davi: Quarenta litros. Dá pra ir e, se precisar, voltar.', 3.5);
        hud.setObjective('Pague no caixa da conveniência');
      },
    });

    list.push({
      pos: S.balcao,
      label: () => (f().falouJair ? 'falar com o frentista' : 'pagar / falar com o frentista'),
      enabled: () => atPosto() && this.jair.root.visible && !f().monitorPosto && (!f().falouJair || f().jairChamou),
      use: () => (f().jairChamou ? this.monitorPosto() : this.talkJair()),
    });

    list.push({
      pos: S.pilhas,
      label: () => 'pegar as pilhas',
      enabled: () => atPosto() && f().falouJair && !f().pilhasPosto,
      use: () => {
        f().pilhasPosto = true;
        this.pilhas += 3;
        audio.pickup();
        hud.say('3 pilhas no bolso. [TAB] abre o inventário', 3.5);
        setTimeout(() => {
          hud.say('Davi: Preciso lavar a cara antes de pegar a estrada de novo.', 3.5);
          hud.setObjective('Lave o rosto no banheiro (lá fora, nos fundos, à direita)');
        }, 3800);
      },
    });

    list.push({
      pos: S.cafe,
      label: () => 'pegar um café',
      enabled: () => atPosto() && !f().cafe,
      use: () => {
        f().cafe = true;
        this.g.player.stamina = 10;
        audio.pickup();
        hud.say('Davi: Café de posto. Tem gosto de moeda.', 3);
      },
    });

    list.push({
      pos: S.banheiroPorta,
      label: () => 'abrir a porta do banheiro',
      enabled: () => atPosto() && !ext.bathDoor.isOpen,
      use: () => {
        ext.bathDoor.open();
        audio.creak(S.banheiroPorta, 0.5);
        if (f().banheiroPosto && !f().jairChamou) {
          f().jairChamou = true;
          ext.setMonitor('vulto');
          setTimeout(() => {
            this.talk([['Seu Jair', '(de longe) Moço! Ô, moço! Vem cá, rapidinho!']]);
            hud.setObjective('Volte à conveniência');
          }, 900);
        }
      },
    });

    list.push({
      pos: S.banheiroPia,
      label: () => 'lavar o rosto',
      enabled: () => atPosto() && f().pilhasPosto && !f().banheiroPosto,
      use: () => this.bathroomPosto(),
    });

    list.push({
      pos: S.orelhao,
      label: () => 'tirar o fone do gancho',
      enabled: () => atPosto() && f().banheiroPosto && !f().orelhao,
      use: async () => {
        f().orelhao = true;
        audio.click(0.6);
        await seq.wait(0.6);
        audio.staticBurst(1.2);
        await this.talk([
          ['Davi', 'Tem linha...?'],
          ['Voz no orelhão', '(chiado) ...tá voltando pra casa, Davizinho?'],
        ], { 'Voz no orelhão': this.g.camera });
        audio.sting();
        hud.say('Davi: ...', 2);
      },
    });

    list.push({
      pos: S.carroPorta,
      label: () => (f().monitorPosto ? 'entrar no carro e ir pra casa do tio' : 'carro'),
      enabled: () => atPosto(),
      use: () => {
        if (!f().abasteceu) return hud.say('Davi: Primeiro gasolina. A casa é no meio do nada.', 3);
        if (!f().falouJair) return hud.say('Davi: Tenho que pagar antes.', 2.5);
        if (!f().monitorPosto) return hud.say('Davi: Ainda não. Vou lavar a cara, senão durmo no volante.', 3);
        this.driveToHouse();
      },
    });
  }

  private async talkJair(): Promise<void> {
    const { cinema, hud, audio } = this.g;
    if (!this.f.abasteceu) {
      hud.say('Seu Jair: Abastece primeiro, depois acerta aqui. Bomba dois tá liberada.', 3.5);
      return;
    }
    this.phase = 'cutscene';
    this.setControl(false);
    const P = POSTO;
    const davi = this.daviCut(true);
    davi?.place(P.x - 2.5, P.z + 5.3, 0);
    if (davi) davi.root.visible = true;
    this.jair.pose('apoiadoBalcao');
    this.jair.lookTarget = new THREE.Vector3(P.x - 2.5, 1.6, P.z + 5.3);
    if (davi) davi.lookTarget = new THREE.Vector3(P.x - 2.5, 1.6, P.z + 7.25);
    this.film('film');
    const who = { 'Seu Jair': this.jair.root, Davi: davi?.root ?? this.g.camera };
    const overDavi = () => cinema.cut([P.x - 2.05, 1.62, P.z + 4.75], [P.x - 2.5, 1.5, P.z + 7.25], { fov: 34, shake: 0.12 });
    const overJair = () => cinema.cut([P.x - 2.95, 1.66, P.z + 7.7], [P.x - 2.5, 1.5, P.z + 5.3], { fov: 34, shake: 0.12 });
    overDavi();
    await this.talk([
      ['Seu Jair', 'Boa noite. Ou bom dia... nessa hora eu já não sei mais.'],
    ], who);
    overJair();
    await this.talk([['Davi', 'Bomba dois. E... vocês têm pilha?']], who);
    overDavi();
    await this.talk([
      ['Seu Jair', 'Pilha? Na prateleira do meio.'],
      ['Seu Jair', 'Engraçado... tinha um senhor que comprava pilha aqui. Caixa inteira, toda semana.'],
      ['Seu Jair', 'Seu Osvaldo. Da estrada velha.'],
    ], who);
    overJair();
    await this.talk([['Davi', 'Osvaldo Ramos. Era meu tio.']], who);
    cinema.move([P.x - 2.35, 1.58, P.z + 6.0], [P.x - 2.42, 1.58, P.z + 6.35], [P.x - 2.5, 1.58, P.z + 7.25], [P.x - 2.5, 1.58, P.z + 7.25], 9, { fov: 30 });
    this.jair.pose('neutro');
    await this.g.seq.wait(1.2);
    await this.talk([
      ['Seu Jair', '...Você é o menino.'],
      ['Seu Jair', 'Ele passou aqui naquela noite. Trinta e um. Comprou pilha... e encheu dois galões de gasolina.'],
      ['Seu Jair', 'E ele não tinha carro.'],
    ], who);
    overJair();
    await this.talk([['Davi', 'Gasolina pra quê?']], who);
    overDavi();
    await this.talk([
      ['Seu Jair', 'Disse que ia queimar uma coisa. Que só fogo resolvia.'],
      ['Seu Jair', 'No dia seguinte a polícia tava lá. A casa trancada por dentro. E nem sinal dele.'],
      ['Seu Jair', 'Vai pra lá agora? De madrugada?'],
    ], who);
    overJair();
    await this.talk([['Davi', 'É minha casa agora.']], who);
    overDavi();
    audio.click(0.5);
    await this.talk([
      ['Seu Jair', '...Leva as pilhas. Por conta da casa. Ele pagou adiantado umas cem vezes.'],
      ['Seu Jair', 'E, menino: aquele celular aí tem lanterna, né? Não anda no escuro lá dentro.'],
    ], who);
    this.f.falouJair = true;
    this.jair.pose('apoiadoBalcao');
    this.endScene();
    hud.setObjective('Pegue as pilhas na prateleira do meio');
  }

  private async bathroomPosto(): Promise<void> {
    const { ext, hud, audio, seq, scene } = this.g;
    this.f.banheiroPosto = true;
    this.setControl(false, true);
    hud.fade(1, 0.5);
    audio.fuel(2.5, ext.spots.banheiroPia); // torneira
    await seq.wait(1.4);
    audio.knock(ext.spots.banheiroPorta, 3);
    await seq.wait(1.6);
    ext.bathLight.intensity = 0;
    hud.fade(0, 0.3);
    await seq.wait(0.8);
    const mw = scene.getObjectByName('mirrorWrite') as THREE.Mesh | undefined;
    if (mw) {
      mw.visible = true;
      const map = (mw.material as THREE.MeshBasicMaterial).map;
      if (map) map.needsUpdate = true;
    }
    ext.bathDoor.close();
    audio.bang(ext.spots.banheiroPorta);
    ext.bathLight.intensity = 5;
    this.setControl(true);
    await seq.wait(0.6);
    this.sms('a fita 03 ainda tá lá.');
    await seq.wait(1.4);
    hud.say('Davi: ...quem é você?', 2.5);
    await seq.wait(3);
    hud.say('Davi: "VOLTA". Tava escrito no espelho. Agora. Por dentro do vidro.', 4.5);
    hud.setObjective('Saia do banheiro');
    this.jair.root.visible = false; // seu Jair foi lá pros fundos
    await seq.wait(2);
    this.jair.root.visible = true;
  }

  private async monitorPosto(): Promise<void> {
    const { ext, hud, audio, seq, level, cinema } = this.g;
    this.f.monitorPosto = true;
    this.phase = 'cutscene';
    this.setControl(false);
    const P = POSTO;
    const davi = this.daviCut(true);
    davi?.place(P.x - 2.6, P.z + 5.4, 0);
    if (davi) davi.root.visible = true;
    this.jair.pose('apontando');
    this.film('film');
    const who = { 'Seu Jair': this.jair.root, Davi: davi?.root ?? this.g.camera };
    cinema.cut([P.x - 3.6, 1.45, P.z + 5.6], [P.x - 3.1, 1.25, P.z + 6.5], { fov: 30 });
    await this.talk([
      ['Seu Jair', 'Tem alguém parado na beira da estrada. Faz uns vinte minutos.'],
      ['Seu Jair', 'Não mexe. Não anda. Lá fora eu não vejo nada... só aqui.'],
    ], who);
    // câmera do posto em tela cheia
    level.entity.visible = true;
    level.setEntityFrozen(true);
    this.placeEntity(v3(P.x - 9.5, P.z - 12.6), ext.postoCam.position);
    this.cctvCam(ext.postoCam, 'CAM 02 · BOMBAS · 31/10/2026');
    this.staticAmt = 0.6;
    audio.staticBurst(0.3);
    await seq.wait(3.0);
    this.staticAmt = 1;
    audio.staticBurst(0.5);
    this.placeEntity(v3(P.x - 2.4, P.z - 7.7), ext.postoCam.position);   // do lado do carro
    await seq.wait(2.4);
    this.staticAmt = 1;
    audio.staticBurst(0.5);
    level.entity.visible = false;
    await seq.wait(1.2);
    audio.sting();
    ext.setMonitor('chiado');
    for (const l of ext.canopyLights) l.intensity = 4;
    this.film('film');
    cinema.cut([P.x - 1.8, 1.6, P.z + 4.6], [P.x - 2.5, 1.5, P.z + 7.25], { fov: 34 });
    this.jair.pose('neutro');
    await this.talk([
      ['Davi', 'Ele tava do lado do meu carro.'],
      ['Seu Jair', '...Vai embora, menino. E não para no caminho por nada.'],
    ], who);
    level.setEntityFrozen(false);
    this.endScene();
    hud.setObjective('Volte para o carro');
  }

  // ==========================================================================
  //  PARTE 2: A ESTRADA (cinemática)
  // ==========================================================================

  private async driveToHouse(): Promise<void> {
    const { ext, cinema, hud, audio, seq, body, player } = this.g;
    this.phase = 'cutscene';
    this.setControl(false);
    const P = POSTO;
    const car = ext.car;
    const davi = this.daviCut(true);
    audio.carDoor({ x: car.position.x, y: 1, z: car.position.z });
    if (davi) {
      ext.driverSeat.add(davi.root);
      davi.place(0, 0, 0);
      davi.pose('dirigindo', 100);
      davi.root.visible = true;
    }
    this.film('film');
    ext.setZone('estrada');
    hud.caption(null);
    this.jair.root.visible = false;

    // 1) o carro deixa o posto
    cinema.watch([P.x - 12, 1.3, P.z - 13.2], car, [0, 0.8, 0], { fov: 38, shake: 0.2 });
    audio.ignition(true, car.position);
    await seq.wait(1.2);
    this.driveCar([[P.x - 8, P.z - 9.5], [P.x - 13, ROAD_Z - 1.6], [P.x - 40, ROAD_Z - 1.6]], 6);
    await seq.wait(4);

    // 2) dentro do carro: mensagem de voz da mãe
    car.position.set(75, 0, ROAD_Z - 1.6);
    car.rotation.y = -Math.PI / 2;
    this.driveCar([[-20, ROAD_Z - 1.6]], 9);
    cinema.follow(car, [-0.42, 1.18, 0.35], [0.36, 1.12, -0.12], { fov: 46, shake: 0.35 });
    hud.caption('ESTRADA VELHA · 02:31');
    await seq.wait(1.5);
    audio.vibrate();
    await this.talk([
      ['Mãe (mensagem de voz)', 'Davi, a Cida me contou que você foi pra casa do Osvaldo.'],
      ['Mãe (mensagem de voz)', 'Filho... vende aquilo. Manda alguém olhar. Você era pequeno, você não lembra direito.'],
      ['Mãe (mensagem de voz)', 'Ele te mandou embora pra te proteger. Ele chorou no telefone a noite inteira.'],
      ['Mãe (mensagem de voz)', 'Não volta lá. Me liga quando ver isso.'],
    ]);
    await seq.wait(0.8);
    await this.talk([['Davi', 'Eu lembro, mãe. Esse é o problema.']]);

    // 3) o carro na estrada, visto de trás
    cinema.follow(car, [0.4, 1.7, -7], [0, 1.0, 8], { fov: 40, shake: 0.3 });
    await seq.wait(3.5);

    // 4) chegada: os faróis acham a casa
    car.position.set(14, 0, ROAD_Z - 1.6);
    car.rotation.y = -Math.PI / 2;
    ext.setZone('casa');
    this.g.level.setMode('blackout');
    cinema.watch([-5.2, 1.1, 24], car, [0, 1.0, 0], { fov: 36, shake: 0.15 });
    hud.caption('CASA DE OSVALDO RAMOS · 02:58');
    await this.driveCar([[3.0, ROAD_Z - 1.6], [1.8, 35], [1.8, 15.2]], 5);
    audio.engine(null);
    await seq.wait(1.0);

    // 5) o Davi sai e olha a casa
    if (davi) {
      body.root.add(davi.root);
      davi.place(2.9, 15.6, Math.PI);
      davi.pose('neutro', 100);
    }
    audio.carDoor({ x: 2.6, y: 1, z: 15.4 });
    cinema.watch([-1.1, 0.45, 9.6], davi?.root ?? car, [0, 1.55, 0], { fov: 30, shake: 0.1 });
    await davi?.walkTo([[1.0, 13.0], [0.3, 11.7]], 1.0);
    if (davi) davi.lookTarget = new THREE.Vector3(0, 3.5, 8);
    await seq.wait(0.8);
    await this.talk([['Davi', 'Oi, tio.']], { Davi: davi?.root ?? car });
    await seq.wait(1);

    // capítulo
    hud.showCine(true);
    hud.cineText('CAPÍTULO 1\nA CASA DO TIO');
    await seq.waitLine(4);
    hud.cineText('');
    this.f.chegou = true;
    davi?.place(0, 10.2, Math.PI);
    this.endScene();
    player.spawn(v3(0, 10.2), 0);
    hud.showCine(false);
    this.saveCheckpoint('casa');
    hud.setObjective('Entre na casa');
    await seq.wait(1.5);
    await this.talk([
      ['Davi', 'Sem luz. Claro.'],
      ['Davi', 'A lanterna do celular vai ter que servir.'],
    ]);
    hud.say('[T] lanterna (gasta bateria) · [TAB] inventário: use as pilhas quando precisar', 6);
  }

  // ==========================================================================
  //  PARTE 3: A CASA — energia, revólver, flashbacks
  // ==========================================================================

  private setupHouseExtras(): void {
    const { level, hud, audio } = this.g;
    // empurrar manequim (saída sem arma): derruba ele no chão
    for (const m of level.mannequins) {
      const p = new THREE.Vector3();
      this.shovePos.set(m.name, p);
      list(this.interactables, {
        pos: p,
        label: () => 'empurrar o manequim',
        enabled: () => this.phase === 'play' && m.holder.visible && m.health > 0 && (!this.hasGun || this.threat === 'none'),
        use: () => {
          m.holder.userData.damage?.(99);
          audio.plasticCreak({ x: m.holder.position.x, y: 1.2, z: m.holder.position.z });
          audio.bang(m.holder.position);
          this.g.player.addRecoil(-0.05);
          hud.say('Davi: Sai da frente!', 2);
          this.g.level.rebuildNav();
        },
      });
    }
    const f = () => this.f;
    const at = (id: string) => level.props[id].getWorldPosition(new THREE.Vector3());
    const inHouse = () => this.f.chegou;

    list(this.interactables, {
      pos: at('quadro'),
      label: () => (!f().quadroVisto ? 'abrir o quadro de luz' : f().fusivel ? 'colocar o fusível e ligar a energia' : 'quadro de luz'),
      enabled: () => inHouse() && !f().energia && this.phase === 'play',
      use: () => {
        if (!f().quadroVisto) {
          f().quadroVisto = true;
          level.props.quadro.userData.open?.();
          audio.creak(at('quadro'), 0.3);
          this.talk([['Davi', 'Falta um fusível. O tio guardava essas coisas numa lata, na cozinha.']]);
          this.refreshObjective();
          return;
        }
        if (!f().fusivel) {
          hud.say('Davi: Sem o fusível não adianta.', 2.5);
          return;
        }
        this.powerOn();
      },
    });

    list(this.interactables, {
      pos: at('fusivel'),
      label: () => 'pegar a lata de fusíveis',
      enabled: () => inHouse() && !f().fusivel,
      use: () => {
        f().fusivel = true;
        level.props.fusivel.visible = false;
        audio.pickup();
        if (!f().fb2) this.flashbackCozinha();
        else this.refreshObjective();
      },
    });

    list(this.interactables, {
      pos: at('recibo'),
      label: () => 'ler a nota fiscal',
      enabled: () => inHouse() && !this.f.reciboLido,
      use: async () => {
        this.f.reciboLido = true;
        audio.click(0.7);
        await this.talk([
          ['', 'VÍDEO CENTRAL · LOCAÇÃO E VENDA · SANTA RITA\n09/10/1998 · 12 FITAS VHS "VIRGENS" · PAGO'],
          ['Davi', '"Virgens", entre aspas. Escrito à mão, por quem vendeu.'],
        ]);
      },
    });

    list(this.interactables, {
      pos: at('revolver'),
      label: () => 'pegar o revólver do tio',
      enabled: () => inHouse() && !f().arma,
      use: async () => {
        f().arma = true;
        level.props.revolver.visible = false;
        audio.pickup();
        this.setGun(true);
        this.g.weapon.setAmmo(CONFIG.magSize, this.g.weapon.reserve); // vem carregado: 6 no tambor
        this.refreshObjective();
        await this.talk([
          ['Davi', 'O trinta e oito do tio. Carregado.'],
          ['Davi', '...Ele dormia com isso do lado do monitor.'],
        ]);
        hud.say('[BOTÃO DIREITO] mirar · [BOTÃO ESQUERDO] atirar · [R] recarregar', 5);
      },
    });
  }

  /** Fusível no lugar: a casa acende cômodo por cômodo... e o boneco da sala mudou de lugar. */
  private async powerOn(): Promise<void> {
    const { level, audio, seq, cinema, hud } = this.g;
    this.f.energia = true;
    this.phase = 'cutscene';
    this.setControl(false);
    audio.click(0.6);
    await seq.wait(0.5);
    audio.click(1.3);
    level.setMode('normal');
    level.setPower(true);
    for (const n of ['corredorA', 'corredorB', 'sala', 'cozinha', 'quarto'] as const) level.flickerLamp(n, 0.3 + Math.random() * 0.6);
    const m = this.mannequin('sala');
    if (m && m.health > 0) {
      m.holder.position.set(1.3, 0, 0.5);
      m.holder.lookAt(-8, 0, -1);
      syncMannequinCollider(m);
    }
    const davi = this.daviCut(true);
    if (davi) davi.root.visible = true;
    this.film('film');
    cinema.move([-8.2, 1.62, -1.45], [-7.3, 1.62, -1.25], [1.3, 1.4, 0.5], [1.3, 1.35, 0.5], 5, { fov: 32, shake: 0.2 });
    audio.duck(4, 0.2);
    await seq.wait(1.6);
    audio.plasticCreak({ x: 1.3, y: 1.2, z: 0.5 });
    await seq.wait(1.4);
    await this.talk([['Davi', '...Ele tava na sala. Eu passei do lado dele.']]);
    this.endScene();
    this.saveCheckpoint('energia');
    hud.setObjective(this.currentObjective());
  }

  // --- FLASHBACK 1 · SALA · 12/10/1998 -----------------------------------------
  private async flashbackSala(): Promise<void> {
    const { cinema, seq, audio } = this.g;
    this.f.fb1 = true;
    this.phase = 'cutscene';
    this.setControl(false);
    this.daviCut(true);
    await this.memoryIn('12 DE OUTUBRO DE 1998', true);
    const kid = this.show(this.kid, 0.35, 4.35, Math.PI, 'sentadoTV');
    const tio = this.show(this.osvaldo, 0, -0.6, 0);
    const who = { 'Tio Osvaldo': tio.root, 'Davi (7 anos)': kid.root };
    kid.lookTarget = new THREE.Vector3(0, 1.0, 1.0);
    // plano 1: atrás da TV, o menino no sofá, o tio entrando pela porta do corredor
    cinema.move([1.5, 0.95, 1.25], [1.2, 1.0, 1.4], [0, 0.85, 4.3], [-0.2, 0.95, 3.6], 7, { fov: 40 });
    await seq.wait(1.0);
    await tio.walkTo([[-0.6, 0.3], [-1.3, 1.6], [-0.9, 3.2]], 1.0);
    tio.faceTo(kid.root.position);
    kid.lookTarget = new THREE.Vector3(-0.9, 1.6, 3.2);
    // plano 2: dois personagens, câmera baixa do lado da TV
    cinema.cut([0.9, 1.0, 2.35], [-0.35, 1.25, 3.9], { fov: 32 });
    await this.talk([
      ['Tio Osvaldo', 'Ó o que o tio trouxe da cidade.'],
      ['Davi (7 anos)', 'É uma filmadora?!'],
      ['Tio Osvaldo', 'Câmera de segurança. Uma em cada cômodo.'],
      ['Davi (7 anos)', 'Pra pegar ladrão?'],
    ], who);
    // ele olha pro canto da sala
    tio.lookTarget = new THREE.Vector3(3.8, 1.6, 0.2);
    await seq.wait(1.2);
    await this.talk([['Tio Osvaldo', '...É. Pra pegar ladrão.']], who);
    // plano 3: o canto. Lento. Nada.
    cinema.move([0.8, 1.6, 4.2], [2.3, 1.6, 2.2], [3.8, 1.5, 0.2], [3.8, 1.45, 0.2], 6, { fov: 30, shake: 0.1 });
    audio.setDread?.(0.6);
    await seq.wait(3.4);
    kid.lookTarget = new THREE.Vector3(3.8, 1.4, 0.2);
    cinema.cut([0.9, 1.0, 2.35], [-0.35, 1.25, 3.9], { fov: 32 });
    await this.talk([
      ['Davi (7 anos)', 'Tio... o que tem ali?'],
      ['Tio Osvaldo', 'Nada, Davizinho. Vê teu desenho.'],
    ], who);
    audio.setDread?.(0);
    await this.memoryOut();
    await this.talk([['Davi', 'Ele ficou olhando pro canto a noite inteira. Eu achava que era brincadeira.']]);
    this.endScene();
    this.refreshObjective();
  }

  // --- FLASHBACK 2 · COZINHA · 26/10/1998 --------------------------------------
  private async flashbackCozinha(): Promise<void> {
    const { cinema, seq, level, audio } = this.g;
    this.f.fb2 = true;
    this.phase = 'cutscene';
    this.setControl(false);
    this.daviCut(true);
    const m = this.mannequin('cozinha');
    const mPos = m?.holder.position.clone();
    const mRot = m?.holder.rotation.y ?? 0;
    await this.memoryIn('26 DE OUTUBRO DE 1998');
    if (m) { m.holder.position.set(-7.6, 0, 1.4); m.holder.rotation.y = 0.4; }
    const kid = this.show(this.kid, -6.5, 2.85, 0, 'sentado');
    const tio = this.show(this.osvaldo, -4.6, 5.6, Math.PI);
    const who = { 'Tio Osvaldo': tio.root, 'Davi (7 anos)': kid.root };
    // plano 1: baixo, por cima da mesa, o boneco ao fundo
    cinema.move([-5.4, 0.95, 4.6], [-5.5, 0.95, 4.3], [-7.4, 1.2, 1.6], [-7.2, 1.2, 1.7], 8, { fov: 34 });
    kid.lookTarget = new THREE.Vector3(-7.6, 1.3, 1.4);
    await seq.wait(1.5);
    await tio.walkTo([[-5.0, 2.2], [-7.0, 2.0]], 0.9);
    tio.faceTo([-7.6, 0, 1.4]);
    tio.pose('pegando');
    await seq.wait(0.8);
    if (m) {
      audio.plasticCreak({ x: -7.6, y: 1.2, z: 1.4 });
      m.holder.rotation.y = 0.4 + Math.PI; // de cara pra parede
    }
    tio.pose('neutro');
    await this.talk([['Davi (7 anos)', 'Tio, por que você vira o boneco pra parede?']], who);
    cinema.cut([-6.3, 1.5, 1.2], [-7.0, 1.55, 2.0], { fov: 30 });
    tio.lookTarget = new THREE.Vector3(-6.5, 1.0, 2.85);
    await this.talk([['Tio Osvaldo', 'Porque ele não gosta que fiquem olhando pra ele.']], who);
    cinema.cut([-7.2, 1.3, 3.8], [-6.5, 0.95, 2.85], { fov: 34 });
    await this.talk([['Davi (7 anos)', 'O boneco?']], who);
    cinema.cut([-6.3, 1.5, 1.2], [-7.0, 1.55, 2.0], { fov: 28 });
    tio.lookTarget = new THREE.Vector3(-8.6, 2.6, 0.2); // a câmera no canto do teto
    await seq.wait(1.4);
    await this.talk([['Tio Osvaldo', '...Termina o leite, Davizinho.']], who);
    await this.memoryOut();
    if (m && mPos) { m.holder.position.copy(mPos); m.holder.rotation.y = mRot; syncMannequinCollider(m); }
    level.props.fusivel.visible = false;
    await this.talk([['Davi', 'Ele não tava falando do boneco.']]);
    this.endScene();
    this.refreshObjective();
  }

  // --- FLASHBACK 3 · ESCRITÓRIO · 27/10/1998 -----------------------------------
  private async flashbackEscritorio(): Promise<void> {
    const { cinema, seq, level, audio } = this.g;
    this.f.fb3 = true;
    await this.memoryIn('27 DE OUTUBRO DE 1998 · 03:10');
    const tio = this.show(this.osvaldo, 6.5, 5.95, 0, 'escrevendo');
    const kid = this.show(this.kid, 6.3, 0.6, Math.PI);
    const who = { 'Tio Osvaldo': tio.root, 'Davi (7 anos)': kid.root };
    // plano 1: de frente pro tio, a luz dos monitores no rosto dele
    cinema.move([6.3, 1.35, 7.05], [6.4, 1.3, 6.85], [6.5, 1.2, 5.9], [6.5, 1.25, 5.95], 8, { fov: 30 });
    await seq.wait(1.6);
    // o menino na porta
    cinema.cut([7.6, 1.5, 6.3], [6.3, 1.0, 0.8], { fov: 34 });
    await kid.walkTo([[6.3, 1.1]], 0.6);
    await this.talk([['Davi (7 anos)', 'Tio... não consigo dormir.']], who);
    cinema.cut([6.3, 1.35, 7.05], [6.5, 1.2, 5.9], { fov: 30 });
    await this.talk([
      ['Tio Osvaldo', '(sem virar) Volta pra cama. E deixa a luz do corredor acesa.'],
      ['Davi (7 anos)', 'Você tá escrevendo o quê?'],
      ['Tio Osvaldo', 'Regras. ...Pra quando eu esquecer.'],
    ], who);
    await kid.walkTo([[6.3, -0.6]], 0.8);
    kid.root.visible = false;
    await seq.wait(0.6);
    // gravação do quarto naquela noite: o menino na cama... e ele do lado
    level.entity.visible = true;
    level.setEntityFrozen(true);
    this.placeEntity(v3(6.6, -6.6), v3(7.6, -7.5));
    const kid2 = this.show(this.kid, 7.4, -7.9, Math.PI);
    kid2.root.rotation.x = 0; // deitado: o corpo some no edredom
    kid2.root.position.y = -0.55;
    this.cctv(4, 'ARQUIVO · 27/10/98 · ');
    this.staticAmt = 0.6;
    audio.staticBurst(0.3);
    await seq.wait(3.2);
    this.staticAmt = 1;
    level.entity.visible = false;
    this.kid.root.visible = false;
    this.film('flashback');
    cinema.cut([6.4, 1.3, 6.95], [6.5, 1.45, 5.95], { fov: 26 });
    tio.pose('neutro');
    await this.talk([['Tio Osvaldo', '(sussurrando) Não... no quarto dele não.']], who);
    level.setEntityFrozen(false);
    this.kid.root.position.y = 0;
    await this.memoryOut();
  }

  // --- FLASHBACK 4 · QUARTO · 29/10/1998 ---------------------------------------
  private async flashbackQuarto(): Promise<void> {
    const { cinema, seq, level, audio, phone } = this.g;
    this.f.fb4 = true;
    this.phase = 'cutscene';
    this.setControl(false);
    this.daviCut(true);
    await this.memoryIn('29 DE OUTUBRO DE 1998 · 04:02');
    level.setMode('memoriaNoite'); // noite de 1998: só a lanterna do tio, sem escritas
    const kid = this.show(this.kid, 7.4, -7.7, Math.PI);
    kid.root.position.y = -0.55;
    const tio = this.show(this.osvaldo, 3.6, -3.0, Math.PI * 0.8);
    tio.holdIn('R', flashlightProp());
    const who = { 'Tio Osvaldo': tio.root, 'Davi (7 anos)': kid.root };
    cinema.move([8.6, 1.9, -9.4], [8.4, 1.8, -9.1], [7.4, 0.6, -7.6], [7.0, 0.7, -7.2], 6, { fov: 34, shake: 0.2 });
    await seq.wait(1.2);
    await tio.walkTo([[5.2, -5.2], [6.4, -6.6]], 0.8);
    tio.faceTo(kid.root.position);
    tio.pose('agachado');
    cinema.cut([6.1, 1.0, -6.0], [7.3, 0.7, -7.6], { fov: 30 });
    await this.talk([
      ['Tio Osvaldo', 'Davi. Acorda. Devagar.'],
      ['Tio Osvaldo', 'Não olha pro lado. Olha só pra mim.'],
      ['Davi (7 anos)', 'Tio...? Tem alguém aqui?'],
    ], who);
    tio.pose('celular'); // ergue a filmadora
    await seq.wait(0.8);
    // pelo visor da filmadora: ele, debruçado na cama
    level.entity.visible = true;
    level.setEntityFrozen(true);
    this.placeEntity(v3(8.5, -7.3), v3(7.4, -7.7));
    const vf = phone.cameras[4];
    const old = vf.position.clone();
    const oldQ = vf.quaternion.clone();
    vf.position.set(6.5, 1.4, -6.6);
    vf.lookAt(8.0, 1.0, -7.4);
    this.cctv(4, 'FILMADORA · REC ● · ');
    this.staticAmt = 0.4;
    await seq.wait(2.8);
    this.staticAmt = 1;
    audio.sting();
    level.entity.visible = false;
    vf.position.copy(old);
    vf.quaternion.copy(oldQ);
    level.setEntityFrozen(false);
    this.film('flashback');
    tio.pose('abracando');
    cinema.cut([6.0, 1.05, -6.3], [6.9, 0.8, -7.3], { fov: 30 });
    await this.talk([
      ['Tio Osvaldo', '...Tem.'],
      ['Tio Osvaldo', 'Amanhã cedo você volta pra casa da sua mãe.'],
      ['Davi (7 anos)', 'E você?'],
      ['Tio Osvaldo', 'Alguém tem que ficar com ele.'],
    ], who);
    await this.memoryOut();
    await this.talk([['Davi', 'No dia seguinte ele me pôs no ônibus. Eu chorei a viagem inteira.']]);
    this.endScene();
  }

  // --- FLASHBACK 5 · PORÃO · A FITA 03 (31/10/1998, 02:58) ---------------------
  private async flashbackFita(): Promise<void> {
    const { cinema, seq, level, audio, phone } = this.g;
    this.f.fb5 = true;
    await this.memoryIn('31 DE OUTUBRO DE 1998 · 02:58');
    level.setMode('memoriaNoite');
    const tio = this.show(this.osvaldo, -5.5, -10.3, 0, 'sentado');
    const who = { 'Tio Osvaldo': tio.root };
    // pelo visor: a fita como foi gravada
    const vf = phone.cameras[6];
    const old = vf.position.clone();
    const oldQ = vf.quaternion.clone();
    vf.position.set(-5.5, 1.43, -9.0);
    vf.lookAt(-5.5, 1.2, -10.4);
    // luz da filmadora
    const lamp = new THREE.PointLight(0xffe0b0, 2.2, 4, 2); // luzinha da filmadora: fraca, senão estoura no visor
    lamp.position.set(-5.5, 1.6, -9.1);
    this.g.scene.add(lamp);
    tio.root.layers.enable(LAYERS.ONLY_CAMERAS);
    tio.root.traverse((o: THREE.Object3D) => o.layers.enable(LAYERS.ONLY_CAMERAS));
    this.cctv(6, 'FITA 03 · ');
    this.staticAmt = 0.5;
    await this.talk([
      ['Tio Osvaldo', 'Trinta e um de outubro. Duas e cinquenta e oito.'],
      ['Tio Osvaldo', 'Davi. Se você tá vendo isso... a casa é sua. Desculpa.'],
    ], who);
    this.film('flashback');
    cinema.move([-6.6, 1.2, -9.2], [-6.4, 1.25, -9.4], [-5.5, 1.2, -10.3], [-5.5, 1.25, -10.3], 12, { fov: 30 });
    await this.talk([
      ['Tio Osvaldo', 'Eu descobri tarde. Ele não é da casa. Ele é da fita.'],
      ['Tio Osvaldo', 'Tudo que a câmera grava dele fica nela. E ele fica com quem guarda a fita.'],
      ['Tio Osvaldo', 'Fogo não pega nela. Eu tentei. Então eu vou levar ela pra longe, bem longe. Ele vai junto.'],
    ], who);
    // de volta ao visor: o escuro da escada atrás dele
    this.cctv(6, 'FITA 03 · ');
    level.entity.visible = true;
    level.setEntityFrozen(true);
    this.placeEntity(v3(-6.3, -11.5), v3(-5.5, -10.3));
    this.staticAmt = 0.3;
    await this.talk([['Tio Osvaldo', '...Ele tá aqui, né? Tá atrás de mim.']], who);
    this.staticAmt = 1;
    audio.staticBurst(0.5);
    this.placeEntity(v3(-5.9, -10.85), v3(-5.5, -10.3));
    await this.talk([['Tio Osvaldo', 'Não assiste, Davi. Queima.']], who);
    audio.sting();
    this.staticAmt = 1;
    level.entity.visible = false;
    level.setEntityFrozen(false);
    this.g.scene.remove(lamp);
    vf.position.copy(old);
    vf.quaternion.copy(oldQ);
    await seq.wait(0.6);
    await this.memoryOut();
  }

  private beginPlay(): void {
    this.phase = 'play';
    this.cctv(null);
    this.g.hud.showCine(false);
    this.setControl(true);
    this.room = roomOf(this.g.player.position);
  }

  /** Liga monitores, LEDs do rack e o celular. */
  private systemOn(): void {
    const { level, phone } = this.g;
    phone.online = true;
    for (const scr of level.monitorScreens) {
      const mat = scr.material as THREE.MeshBasicMaterial;
      mat.map = phone.feedTexture;
      mat.color.set(0xa8c8a8);
      mat.needsUpdate = true;
    }
    (level.props.rackLeds.userData.mat as THREE.MeshBasicMaterial).color.set(0x30ff40);
  }

  private async systemCutscene(): Promise<void> {
    const { hud, seq, audio, level, phone } = this.g;
    this.f.sistema = true;
    this.phase = 'cutscene';
    this.setControl(false, true);
    audio.click(0.7);
    await seq.wait(0.4);
    audio.click(1.2);
    this.systemOn();
    audio.staticBurst(0.6);
    await seq.wait(1.0);
    hud.say('Davi: ...conectou.', 2.5);
    await seq.wait(1.6);
    if (!this.f.fb3) {
      this.daviCut(true);
      await this.flashbackEscritorio();
      this.daviCut(false);
      this.film(null);
      this.hideActors();
    }

    // Tour rápido pelas câmeras: ele está no quarto
    for (const [cam, dur] of [[0, 1.6], [2, 1.6], [4, 2.8]] as [number, number][]) {
      this.cctv(cam);
      audio.staticBurst(0.2);
      this.staticAmt = 0.6;
      level.entity.visible = cam === 4;
      if (cam === 4) this.placeEntity(GUARD_SPOT, phone.cameras[4].position);
      await seq.wait(dur);
    }
    level.entity.visible = false;
    this.cctv(null);
    audio.staticBurst(0.3);
    this.phase = 'play';
    this.setControl(true);
    hud.say('Davi: Tem alguém no quarto. Em pé. Do lado da cama. ...Igual naquela noite.', 4.5);
    hud.setObjective(this.currentObjective());
    this.saveCheckpoint('sistema');
    await seq.wait(4.5);
    hud.say('[F] celular · [Q] ou rodinha troca de câmera · [1-7] câmera direta · [T] lanterna', 6);
    await seq.wait(7);
    this.sms('ele já te viu.');
    await seq.wait(5);
    hud.say('Davi: ...quem tá mandando isso?', 3);
  }

  private async corridorScare(): Promise<void> {
    const { seq, level, phone, player, camera, audio, hud } = this.g;
    this.f.corredorSusto = true;
    await seq.wait(1.4);
    if (this.threat !== 'none' || this.room !== 'corredor') { this.f.corredorSusto = false; return; }
    camera.getWorldDirection(_fwd);
    _fwd.y = 0;
    _fwd.normalize();
    const pos = player.position.clone().addScaledVector(_fwd, -1.3);
    pos.z = THREE.MathUtils.clamp(pos.z, -1.6, -0.4);
    pos.x = THREE.MathUtils.clamp(pos.x, -8.6, 8.6);
    this.placeEntity(pos, player.position);
    level.entity.visible = true;
    phone.select(2);
    phone.raise();
    audio.duck(4);
    audio.setFear(0.8);
    audio.heartbeat();
    audio.setEntityBreath({ x: pos.x, y: 1.3, z: pos.z }, 1);
    await seq.wait(3.2);
    level.entity.visible = false;
    audio.setEntityBreath(null, 0);
    audio.setFear(0);
    audio.staticBurst(0.35);
    hud.say('Davi: ...tinha alguém atrás de mim?', 3.5);
  }

  private async kitchenScare(): Promise<void> {
    const { seq, level, audio, hud, player } = this.g;
    this.f.cozinhaSusto = true;
    audio.duck(2.5);
    await seq.wait(0.9);
    audio.bang(this.g.level.props.radio.position);
    level.breakLamp('cozinha');
    const m = this.mannequin('cozinha');
    if (m && m.health > 0) m.holder.lookAt(player.position.x, 0, player.position.z);
    await seq.wait(1.4);
    hud.say('Davi: ...só a lâmpada. Foi só a lâmpada.', 3.5);
    await seq.wait(3.5);
    this.setRadio(true);
    await seq.wait(1.2);
    hud.say('Davi: O rádio... ligou sozinho.', 3);
  }

  private async bathroomScare(): Promise<void> {
    const { seq, level, audio, hud, player } = this.g;
    this.f.banheiroSusto = true;
    this.banheiroPending = false;
    const m = this.mannequin('banheiro');
    if (!m) return;
    audio.duck(3);
    level.flickerLamp('banheiro', 0.7);
    m.holder.visible = true;
    m.holder.position.set(-0.5, 0, -2.55);
    m.holder.lookAt(player.position.x, 0, player.position.z);
    syncMannequinCollider(m);
    audio.plasticCreak({ x: -0.5, y: 1.2, z: -2.55 });
    audio.bang();
    await seq.wait(1.2);
    hud.say('Davi: Esse... não tava aqui.', 3);
    await seq.wait(2);
    this.sms('atrás de você.');
    await seq.wait(5);
    if (m.health > 0 && this.room === 'banheiro') hud.say(this.hasGun ? 'Davi: Vou ter que tirar ele do caminho. [atire ou E pra empurrar]' : 'Davi: Vou ter que tirar ele do caminho. [E] empurrar', 4);
  }

  private async tapeCutscene(): Promise<void> {
    const { hud, seq, audio, level, phone } = this.g;
    this.f.fita = true;
    this.hide('fita');
    audio.pickup();
    this.phase = 'cutscene';
    this.setControl(false, true);
    this.setRadio(false);
    audio.duck(6, 0);
    hud.say('Davi: FITA 03.', 2);
    await seq.wait(1.8);
    hud.say('Davi: "Não assiste." ...Desculpa, tio. Eu preciso saber.', 3.5);
    await seq.wait(3.4);
    audio.click(0.8);
    audio.staticBurst(0.6);
    this.daviCut(true);
    await this.flashbackFita();
    // de volta: o Davi na frente das TVs, a imagem chiando
    const davi = this.g.body.actor;
    if (davi) { davi.place(-7.05, -10.6, Math.PI); davi.root.visible = true; davi.pose('agachado', 100); }
    this.g.cinema.cut([-6.4, 0.9, -11.3], [-7.1, 1.1, -10.6], { fov: 30 });
    await seq.wait(1.0);
    await this.talk([['Davi', 'Ele não conseguiu. E agora a fita tá comigo.']]);
    this.daviCut(false);
    this.film(null);
    this.hideActors();

    audio.sting();
    level.setPower(false);
    this.staticAmt = 1;
    await seq.wait(0.5);
    level.doors.frente.close();
    audio.bang();
    level.rebuildNav();
    await seq.wait(0.6);

    // SALA: ele está na porta da frente
    this.placeEntity(HUNT_START, phone.cameras[0].position);
    level.entity.visible = true;
    this.cctv(0);
    await seq.wait(2.8);
    // CORREDOR: os bonecos saíram do lugar
    this.relocateMannequinsForHunt();
    this.cctv(2);
    audio.staticBurst(0.3);
    this.staticAmt = 0.6;
    await seq.wait(2.4);
    audio.staticBurst(0.4);
    this.staticAmt = 1;
    this.cctv(null);
    this.phase = 'play';
    this.setControl(true);
    this.saveCheckpoint('fuga');
    this.startHunt();
    hud.say('Davi: A porta da frente bateu. Ele tá lá.', 3.5);
    await seq.wait(4);
    hud.say(this.f.chaveFundos ? 'Davi: Pelos fundos. Agora.' : 'Davi: O bilhete... a chave dos fundos tá no escritório.', 4);
    await seq.wait(4.5);
    hud.say('[ESPAÇO] pula pra câmera que vê movimento · os números vermelhos no celular mostram onde ele está', 6);
    await seq.wait(5);
    this.sms('devolve.');
  }

  /** SMS de número desconhecido: vibra, aparece no celular e no canto da tela. */
  private sms(text: string): void {
    if (this.phase === 'dead') return;
    this.g.audio.vibrate();
    this.g.phone.showMessage(text, 7);
    this.g.hud.sms(text);
  }

  private setRadio(on: boolean): void {
    const radio = this.g.level.props.radio;
    this.radioOn = on;
    this.radioT = on ? 25 : 0;
    this.g.audio.radio(radio.position, on);
    const dial = radio.userData.dial as THREE.MeshBasicMaterial | undefined;
    dial?.color.setHex(on ? 0xffb040 : 0x3a3218);
  }

  /** Secretária eletrônica: o tio deixou uma mensagem pro Davi criança. */
  private async playMachine(): Promise<void> {
    const { hud, seq, audio, level } = this.g;
    this.busy = true;
    const pos = level.props.secretaria.position;
    audio.click(0.5);
    audio.duck(30, 0.25);
    await seq.wait(0.5);
    for (const [who, text, dur] of MACHINE) {
      hud.say(`${who}: ${text}`, dur);
      if (who !== 'SECRETÁRIA') audio.voice(pos, dur - 0.6, 0.95);
      else audio.voice(pos, dur - 0.8, 1.25);
      await seq.wait(dur);
    }
    audio.click(0.4);
    audio.duck(0.1, 1);
    level.props.secretaria.userData.ledOff?.();
    if (!this.f.secretariaOuvida) {
      this.f.secretariaOuvida = true;
      await seq.wait(1);
      hud.say('Davi: Do orelhão do posto. O mesmo de hoje.', 3.5);
      await seq.wait(3.6);
      hud.say(this.f.chaveEscritorio ? 'Davi: ...Ele tava parado na beira da estrada. Igual hoje.' : 'Davi: Mesa da cozinha. A chave do escritório.', 3.5);
    }
    this.busy = false;
  }

  /** FITA 02 no videocassete do porão: arquivo da câmera do banheiro, 28/10/98. */
  private async watchTape02(): Promise<void> {
    const { hud, seq, audio, level } = this.g;
    this.busy = true;
    this.phase = 'cutscene';
    this.setControl(false, true);
    audio.click(0.8);
    audio.staticBurst(0.8);
    this.staticAmt = 1;
    await seq.wait(0.8);
    const wasVisible = level.entity.visible;
    const oldPos = level.entity.position.clone();
    level.entity.visible = false;
    this.cctv(5, 'FITA 02 · 28/10/98 · ');
    await seq.wait(3);
    audio.staticBurst(0.25);
    this.staticAmt = 0.7;
    // segundo corte: ele de pé atrás de onde o tio estava (na frente do espelho)
    this.placeEntity(v3(1.0, -5.3), v3(1.6, -6.9));
    level.entity.visible = true;
    await seq.wait(2.6);
    audio.sting();
    this.staticAmt = 1;
    await seq.wait(0.4);
    level.entity.visible = wasVisible;
    level.entity.position.copy(oldPos);
    this.cctv(null);
    this.phase = 'play';
    this.setControl(true);
    hud.say('Davi: ...ele tava atrás do tio. No espelho.', 3.5);
    this.f.fita02Vista = true;
    this.busy = false;
  }

  /**
   * Diretor de sustos (fora da perseguição): de tempos em tempos acontece alguma coisa
   * em OUTRO cômodo — batida, passos, madeira estalando, lâmpada falhando. A maioria
   * não dá em nada: é o "susto vazio" que mantém a tensão.
   */
  private updateDirector(dt: number): void {
    if (!this.f.salaEntrou || this.busy || this.noteOpen || this.threat !== 'none') return;
    this.directorT -= dt;
    const { audio, player, level } = this.g;
    // estalos baixinhos o tempo todo
    if (Math.random() < dt * 0.08) {
      const a = Math.random() * Math.PI * 2;
      const d = 3 + Math.random() * 6;
      audio.houseCreak({ x: player.position.x + Math.cos(a) * d, y: 2.4, z: player.position.z + Math.sin(a) * d });
    }
    if (this.directorT > 0) return;
    this.directorT = 22 + Math.random() * 28;
    const far = (min: number, max: number) => {
      const a = Math.random() * Math.PI * 2;
      const d = min + Math.random() * (max - min);
      return { x: player.position.x + Math.cos(a) * d, y: 1.2, z: player.position.z + Math.sin(a) * d };
    };
    const events = [
      () => audio.knock(far(5, 9), 2 + Math.floor(Math.random() * 3)),
      () => {
        const p = far(6, 10);
        const dir = Math.random() * Math.PI * 2;
        for (let i = 0; i < 4; i++) {
          setTimeout(() => audio.heavyStep({ x: p.x + Math.cos(dir) * i * 0.8, y: 0, z: p.z + Math.sin(dir) * i * 0.8 }, 0.7), i * 650);
        }
      },
      () => audio.creak(far(4, 8), 0.35),
      () => {
        const rooms: ['sala', 'quarto', 'corredorA', 'corredorB', 'banheiro'] = ['sala', 'quarto', 'corredorA', 'corredorB', 'banheiro'];
        level.flickerLamp(rooms[Math.floor(Math.random() * rooms.length)], 0.5 + Math.random() * 0.6);
      },
      () => audio.bang(far(7, 12)),
    ];
    events[Math.floor(Math.random() * events.length)]();
  }

  private relocateMannequinsForHunt(): void {
    const spots: [string, THREE.Vector3][] = [['quarto', v3(-3.0, -1.0)], ['sala', v3(2.5, -1.2)], ['cozinha', v3(-6.0, 2.0)]];
    for (const [name, pos] of spots) {
      const m = this.mannequin(name);
      if (!m || m.health <= 0) continue;
      m.holder.position.copy(pos);
      syncMannequinCollider(m);
    }
  }

  private startHunt(): void {
    const { level, phone } = this.g;
    this.threat = 'hunt';
    this.huntTime = 0;
    this.stunT = 3;
    this.glitchT = 9;
    phone.online = true;
    level.entity.visible = true;
    level.entity.position.copy(HUNT_START);
    for (const m of level.mannequins) m.hitCooldown = 3;
    this.g.hud.setObjective(this.currentObjective());
  }

  private async ending(): Promise<void> {
    const { hud, seq, audio, level, body } = this.g;
    this.phase = 'end';
    this.threat = 'none';
    this.g.level.setEntityFrozen(false);
    this.setControl(false);
    audio.setFear(0);
    this.fear = 0;
    audio.setEntityBreath(null, 0);
    audio.setPlayerBreath(0);
    clearProgress();
    hud.fade(1, 0.6);
    await seq.wait(0.7);
    level.doors.fundos.open();
    audio.creak();
    body.root.visible = false;
    for (const m of level.mannequins) if (m.health > 0) m.holder.visible = false;
    await seq.wait(1.4);

    // CAM 02 COZINHA, depois que o Davi saiu. A regra continua valendo:
    // com a câmera olhando ele não se mexe; ele só anda nos chiados.
    const door = v3(-9.6, 4.7);  // lá fora, por onde o Davi correu
    level.entity.visible = false;
    this.cctv(1);
    hud.fade(0, 0.2);
    await seq.wait(2.4);          // cozinha vazia, porta dos fundos escancarada

    // chiado 1: ele aparece parado no meio da cozinha, virado pra porta
    this.staticAmt = 1;
    audio.staticBurst(0.6);
    this.placeEntity(v3(-7.3, 5.9), door);
    level.entity.visible = true;
    level.setEntityFrozen(true);
    await seq.wait(2.6);

    // chiado 2: já está na porta, olhando pra fora
    this.staticAmt = 1;
    audio.staticBurst(0.6);
    this.placeEntity(v3(-8.45, 4.7), door);
    await seq.wait(2.4);

    // chiado 3: sumiu. Só os passos pesados lá fora, indo embora
    this.staticAmt = 1;
    audio.staticBurst(0.7);
    level.entity.visible = false;
    await seq.wait(0.6);
    for (let i = 0; i < 4; i++) {
      audio.heavyStep(v3(-10.5 - i * 1.2, 4.7 + i * 0.4), 0.9 - i * 0.2);
      await seq.wait(0.75);
    }
    await seq.wait(1.2);
    audio.sting();
    this.staticAmt = 1;
    await seq.wait(0.5);
    level.setEntityFrozen(false);
    this.cctv(null);

    // ---- lá fora: o carro. O Davi sai vivo... com a fita. ----
    const { ext, cinema } = this.g;
    const car = ext.car;
    const P = POSTO;
    const w = (x: number, y: number, z: number): [number, number, number] => {
      car.updateMatrixWorld();
      return car.localToWorld(new THREE.Vector3(x, y, z)).toArray() as [number, number, number];
    };
    body.root.visible = true;
    this.parkCarAtHouse();
    ext.setHeadlights(false);
    const davi = this.daviCut(true);
    if (davi) {
      ext.driverSeat.add(davi.root);
      davi.place(0, 0, 0);
      davi.pose('dirigindo', 100);
      davi.root.visible = true;
    }
    const tapeMat = new THREE.MeshStandardMaterial({ color: 0x101010, roughness: 0.6 });
    const tape = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.025, 0.1), tapeMat);
    tape.position.set(-0.36, 0.6, -0.1);
    tape.rotation.y = 0.3;
    car.add(tape);
    this.film('film');
    cinema.follow(car, [-0.42, 1.18, 0.35], [0.36, 1.12, -0.12], { fov: 46, shake: 0.7 });
    audio.carDoor({ x: car.position.x, y: 1, z: car.position.z });
    audio.setPlayerBreath(1);
    await this.talk([['Davi', 'Vai. Vai, vai, vai...']]);
    audio.ignition(false, car.position);
    await seq.wait(1.4);
    audio.ignition(false, car.position);
    await seq.wait(1.4);
    audio.ignition(true, car.position);
    await seq.wait(0.9);
    ext.setHeadlights(true);
    // a casa ficando pra trás, vista da varanda
    cinema.watch([-0.6, 1.4, 10.6], car, [0, 0.9, 0], { fov: 40, shake: 0.2 });
    this.driveCar([[1.8, 30], [3.5, ROAD_Z + 1.6], [30, ROAD_Z + 1.6]], 7);
    await seq.wait(5);

    // dentro do carro, na estrada
    car.position.set(40, 0, ROAD_Z + 1.6);
    car.rotation.y = Math.PI / 2;
    this.driveCar([[95, ROAD_Z + 1.6]], 9);
    ext.setZone('estrada');
    cinema.follow(car, [-0.42, 1.18, 0.35], [0.36, 1.12, -0.12], { fov: 46, shake: 0.4 });
    this.g.hud.caption('ESTRADA VELHA · 04:12');
    await seq.wait(2);
    this.sms('olha atrás.');
    await seq.wait(2.4);
    davi?.pose('celular');
    await seq.wait(1.2);
    // pela câmera do celular: o banco de trás... vazio
    this.cctvCam(this.carCam, 'CELULAR · CÂMERA · REC ●');
    const aim = () => {
      this.carCam.position.fromArray(w(0.22, 1.25, 0.05));
      this.carCam.lookAt(new THREE.Vector3(...w(-0.1, 0.95, -1.1)));
    };
    aim();
    for (let t = 0; t < 30; t++) { await seq.wait(0.1); aim(); }
    this.film('film');
    davi?.pose('dirigindo');
    cinema.follow(car, [-0.42, 1.18, 0.35], [0.36, 1.12, -0.12], { fov: 46, shake: 0.3 });
    audio.setPlayerBreath(0.4);
    await this.talk([
      ['Davi', '...Nada. Não tem nada.'],
      ['Davi', 'O tio comprou dois galões no posto. Pra queimar a fita.'],
      ['Davi', 'Então é isso que eu vou fazer.'],
    ]);

    // ---- de volta ao Posto Santa Rita ----
    ext.setZone('posto');
    ext.setMonitor('normal');
    for (const l of ext.canopyLights) l.intensity = 26;
    car.position.set(P.x - 30, 0, ROAD_Z + 1.6);
    car.rotation.y = Math.PI / 2;
    this.g.hud.caption('POSTO SANTA RITA · 04:40');
    this.show(this.jair, P.x - 0.4, P.z - 5.0, -Math.PI / 2);
    cinema.watch([P.x + 6, 0.6, P.z - 9.5], car, [0, 0.9, 0], { fov: 34, shake: 0.2 });
    await this.driveCar([[P.x - 12, ROAD_Z + 1.6], [P.x - 8, P.z - 6.2], [P.x - 3, P.z - 6.2]], 6);
    audio.engine(null);
    car.remove(tape);
    this.jair.faceTo(new THREE.Vector3(P.x - 1.8, 0, P.z - 5.0));
    if (davi) {
      body.root.add(davi.root);
      davi.place(P.x - 1.8, P.z - 5.0, Math.PI / 2);
      davi.pose('neutro', 100);
      davi.holdIn('R', tape);
      tape.position.set(0, 0, 0.05);
      tape.rotation.set(0, 0, 0);
    }
    audio.carDoor({ x: P.x - 2.5, y: 1, z: P.z - 6 });
    const who = { 'Seu Jair': this.jair.root, Davi: davi?.root ?? car };
    const onJair = () => cinema.cut([P.x - 2.4, 1.6, P.z - 5.35], [P.x - 0.4, 1.55, P.z - 5.0], { fov: 34 });
    const onDavi = () => cinema.cut([P.x + 0.1, 1.6, P.z - 4.6], [P.x - 1.8, 1.5, P.z - 5.0], { fov: 34 });
    onJair();
    await this.talk([['Seu Jair', 'Menino! Achei que você não ia voltar.']], who);
    onDavi();
    davi?.pose('pegando');
    await this.talk([['Davi', 'Os dois galões que o meu tio comprou aqui. Era pra queimar isso.']], who);
    onJair();
    this.jair.lookTarget = new THREE.Vector3(P.x - 1.5, 1.2, P.z - 5.0);
    await seq.wait(1.0);
    await this.talk([['Seu Jair', '...Eu pego o galão.']], who);

    // a fita no chão, gasolina, fogo
    davi?.pose('agachado');
    davi?.holdIn('R', null);
    tape.position.set(P.x - 1.1, 0.02, P.z - 6.6);
    tape.rotation.set(0, 0.6, 0);
    this.g.scene.add(tape);
    cinema.move([P.x - 0.2, 0.35, P.z - 7.3], [P.x - 0.4, 0.3, P.z - 7.1], [P.x - 1.1, 0.05, P.z - 6.6], [P.x - 1.1, 0.05, P.z - 6.6], 9, { fov: 30, shake: 0.2 });
    audio.fuel(2.2, { x: P.x - 1.1, y: 0.2, z: P.z - 6.6 });
    await seq.wait(2.4);
    audio.click(1.6);
    await seq.wait(0.5);
    const fire = new THREE.Group();
    const fl = new THREE.PointLight(0xff7a20, 0, 7, 1.4);
    fl.position.y = 0.4;
    const flameMat = new THREE.MeshBasicMaterial({ color: 0xff8a30, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false });
    const flames = [0, 1, 2, 3].map((i) => {
      const f2 = new THREE.Mesh(new THREE.ConeGeometry(0.12 + i * 0.03, 0.5 + i * 0.12, 6, 1, true), flameMat);
      f2.position.set((i - 1.5) * 0.06, 0.25, ((i * 7) % 3 - 1) * 0.05);
      fire.add(f2);
      return f2;
    });
    fire.add(fl);
    fire.position.copy(tape.position);
    this.g.scene.add(fire);
    audio.bang({ x: fire.position.x, y: 0.3, z: fire.position.z });
    // queima por uns segundos... e apaga sozinho, de uma vez
    for (let t = 0; t < 40; t++) {
      const k = t < 30 ? 1 : (40 - t) / 10;
      fl.intensity = (14 + Math.random() * 8) * k;
      flames.forEach((f2, i) => { f2.scale.set(1, (0.7 + Math.random() * 0.6) * k + 0.01, 1); f2.rotation.y = t * 0.3 + i; });
      await seq.wait(0.1);
    }
    this.g.scene.remove(fire);
    audio.staticBurst(0.4);
    await seq.wait(0.8);
    cinema.cut([P.x - 1.0, 0.45, P.z - 7.05], [P.x - 1.1, 0.02, P.z - 6.6], { fov: 24, shake: 0.1 });
    await seq.wait(1.6); // a fita inteira. Nem a etiqueta chamuscou.
    onDavi();
    davi?.pose('neutro');
    await this.talk([['Davi', '...Não pegou.']], who);
    onJair();
    await this.talk([
      ['Seu Jair', 'Não pega. Teu tio tentou aqui mesmo, nesse chão. Duas vezes.'],
      ['Seu Jair', 'Depois voltou pra casa. Disse que ia levar a fita pra longe de todo mundo.'],
    ], who);
    onDavi();
    await this.talk([['Davi', 'Ele não conseguiu sair de casa.']], who);
    davi?.holdIn('R', tape);
    tape.position.set(0, 0, 0.05);
    tape.rotation.set(0, 0, 0);
    await seq.wait(0.6);
    await this.talk([['Davi', 'Eu consegui.']], who);
    onJair();
    this.jair.lookTarget = new THREE.Vector3(P.x - 1.8, 1.3, P.z - 5.0);
    await this.talk([
      ['Seu Jair', '...Deixa eu ver essa fita.'],
      ['Seu Jair', 'Vídeo Central. Teu tio comprava fita virgem lá, na cidade. Na locadora do Elias.'],
    ], who);
    onDavi();
    await this.talk([['Davi', 'E esse Elias?']], who);
    onJair();
    await this.talk([['Seu Jair', 'Fechou a loja em 2003. Do jeito que teu tio sumiu: trancado por dentro.']], who);
    await seq.wait(0.8);

    // última imagem: a câmera do posto. Ele está atrás do Davi.
    level.entity.scale.setScalar(1);
    level.entity.visible = true;
    level.setEntityFrozen(true);
    this.placeEntity(v3(P.x - 2.7, P.z - 4.3), v3(P.x - 1.8, P.z - 5.0));
    this.cctvCam(ext.postoCam, 'CAM 02 · BOMBAS · 31/10/2026 · 04:43');
    this.staticAmt = 0.4;
    audio.duck(5, 0.1);
    await seq.wait(4.2);
    audio.sting();
    this.staticAmt = 1;
    hud.fade(1, 0.05);
    audio.setPlayerBreath(0);
    await seq.wait(1.6);
    level.entity.visible = false;
    level.setEntityFrozen(false);
    this.hideActors();
    this.jair.root.visible = false;
    this.film(null);
    this.cctv(null);
    hud.showCine(true);
    hud.fade(0, 0.1);

    hud.setCineHint('ESPAÇO / CLIQUE avança');
    for (const line of OUTRO) {
      hud.cineText(line);
      await seq.waitLine(readTime(line));
    }
    hud.cineText('FIM DO CAPÍTULO 1', true);
    await seq.waitLine(4);
    hud.cineText('');
    hud.showCine(false);
    this.sms('obrigado por me tirar de lá.');
    await seq.wait(4);
    hud.showCine(true);
    const found = NOTE_ORDER.filter((n) => this.notesRead.has(n)).length;
    // o capítulo 2 fica liberado e começa ao clicar
    unlockChapter(2);
    this.finish('FIM DO CAPÍTULO 1', `bilhetes encontrados: ${found}/5 · clique para começar o CAPÍTULO 2`, { chapter: 2, cp: 'novo' } as unknown as SaveData);
  }

  private async die(): Promise<void> {
    if (this.phase === 'dead' || this.phase === 'end') return;
    const { audio, seq } = this.g;
    this.g.level.setEntityFrozen(false);
    this.phase = 'dead';
    this.threat = 'none';
    this.setControl(false);
    audio.sting();
    audio.setFear(0);
    audio.setEntityBreath(null, 0);
    audio.setPlayerBreath(0);
    this.staticAmt = 1;
    await seq.wait(1.2);
    // volta pro estado do checkpoint, mas bilhetes lidos depois dele continuam contando
    const save = this.snapshot ?? this.saveData();
    save.notes = [...new Set([...save.notes, ...this.notesRead])];
    this.finish('SINAL PERDIDO', 'clique para voltar ao último checkpoint', save);
  }

  private finish(title: string, sub: string, save: SaveData | null): void {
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

  private currentObjective(): string {
    const f = this.f;
    if (!f.chegou) {
      if (!f.abasteceu) return 'Abasteça o carro';
      if (!f.falouJair) return 'Pague no caixa da conveniência';
      if (!f.pilhasPosto) return 'Pegue as pilhas na prateleira do meio';
      if (!f.banheiroPosto) return 'Lave o rosto no banheiro (lá fora, nos fundos, à direita)';
      if (!f.monitorPosto) return f.jairChamou ? 'Volte à conveniência' : 'Saia do banheiro';
      return 'Volte para o carro';
    }
    if (f.fita) {
      return f.chaveFundos
        ? 'Fuja pela porta dos fundos (cozinha)'
        : 'Pegue a chave dos fundos no escritório e fuja pela cozinha';
    }
    if (!f.energia) {
      if (!f.frenteAberta) return 'Entre na casa';
      if (!f.quadroVisto) return 'Ache o quadro de luz (fim do corredor, à esquerda)';
      if (!f.fusivel) return 'Procure a lata de fusíveis na cozinha';
      return 'Coloque o fusível no quadro de luz';
    }
    if (f.poraoAberto) return 'Encontre a Fita 03 no porão';
    if (f.chavePorao) return 'Abra o porão (lado oeste do corredor)';
    if (f.escritorioAberto && !f.arma) return 'Pegue o revólver do tio (em cima da mesa do escritório)';
    if (f.sistema) return this.notesRead.has('bilhete2')
      ? 'Abra a gaveta do criado-mudo no quarto (código 3110)'
      : 'Procure a chave do porão (leia o bilhete na mesa do escritório)';
    if (f.escritorioAberto) return 'Ligue o sistema de câmeras (rack no escritório)';
    if (f.chaveEscritorio) return 'Abra o escritório (lado leste do corredor)';
    return 'Procure a chave do escritório (o tio deixava as chaves na cozinha)';
  }

  private refreshObjective(): void {
    this.g.hud.setObjective(this.currentObjective());
  }

  private hide(id: string): void {
    this.picked.add(id);
    const o = this.g.level.props[id];
    if (o) o.visible = false;
  }

  private setupInteractables(): void {
    const { level, hud, audio, weapon } = this.g;
    const f = () => this.f;
    const at = (id: string) => level.props[id].getWorldPosition(new THREE.Vector3());
    const list: Interactable[] = [];

    // Bilhetes
    for (const id of NOTE_ORDER) {
      list.push({
        pos: at(id),
        label: () => 'pegar bilhete',
        enabled: () => (id !== 'bilhete2' || f().sistema) && !this.notesRead.has(id),
        use: () => {
          this.hide(id);
          this.openNote(id);
        },
      });
    }

    // Munição
    for (const id of ['municao1', 'municao2', 'municao3']) {
      list.push({
        pos: at(id),
        label: () => 'pegar munição',
        enabled: () => !this.picked.has(id),
        use: () => {
          this.hide(id);
          weapon.addAmmo(6);
          audio.pickup();
          hud.say(this.hasGun ? '+6 balas .38' : 'Davi: Balas .38... de quê, se eu nem tenho arma?', 3);
        },
      });
    }

    // Porta da frente
    list.push({
      pos: level.doors.frente.center(),
      label: () => (f().fita ? 'porta da frente' : 'abrir porta'),
      enabled: () => !level.doors.frente.isOpen,
      use: () => {
        if (f().fita) {
          audio.bang();
          hud.say('Davi: Trancou sozinha! ...pelos fundos.', 3);
          return;
        }
        f().frenteAberta = true;
        level.doors.frente.open();
        level.rebuildNav();
        audio.creak();
      },
    });

    // Chave do escritório (cozinha)
    list.push({
      pos: at('chaveEscritorio'),
      label: () => 'pegar chave',
      enabled: () => !f().chaveEscritorio,
      use: () => {
        f().chaveEscritorio = true;
        this.hide('chaveEscritorio');
        audio.pickup();
        hud.say('Davi: Chave do escritório.', 2.5);
        this.refreshObjective();
        // a lâmpada só pode estourar se estiver acesa: sem energia, o susto fica pra depois
        if (f().energia) this.kitchenScare();
      },
    });

    // Porta do escritório
    list.push({
      pos: level.doors.escritorio.center(),
      label: () => (f().chaveEscritorio ? 'destrancar porta' : 'porta do escritório'),
      enabled: () => !level.doors.escritorio.isOpen,
      use: () => {
        if (!f().chaveEscritorio) {
          audio.click(0.4);
          hud.say('Davi: Trancada. O tio deixava as chaves na cozinha.', 3.5);
          if (f().salaEntrou) hud.setObjective('Procure a chave do escritório na cozinha');
          return;
        }
        f().escritorioAberto = true;
        level.doors.escritorio.open();
        level.rebuildNav();
        audio.creak();
        this.refreshObjective();
      },
    });

    // Rack do sistema
    list.push({
      pos: at('rack'),
      label: () => (f().energia ? 'ligar o sistema de câmeras' : 'rack das câmeras (sem energia)'),
      enabled: () => !f().sistema && f().escritorioAberto,
      use: () => {
        if (!f().energia) {
          audio.click(0.4);
          hud.say('Davi: Nada. Tudo apagado... primeiro a luz. O quadro fica no fim do corredor.', 4);
          hud.setObjective(this.currentObjective());
          return;
        }
        this.systemCutscene();
      },
    });

    // Gaveta do criado-mudo (chave do porão)
    list.push({
      pos: at('chavePorao'),
      label: () => (this.notesRead.has('bilhete2') ? 'abrir gaveta (3110)' : 'gaveta com cadeado'),
      enabled: () => !f().chavePorao,
      use: () => {
        if (!this.notesRead.has('bilhete2')) {
          audio.click(0.4);
          hud.say('Davi: Cadeado de 4 números. Preciso do código.', 3);
          return;
        }
        f().chavePorao = true;
        audio.click(1.1);
        audio.pickup();
        hud.say('Davi: 3-1-1-0... abriu. A chave do porão.', 3);
        this.refreshObjective();
        if (this.threat === 'guard') this.stopGuard();
        this.saveCheckpoint('quarto');
        if (!f().fb4) setTimeout(() => this.flashbackQuarto(), 1800);
      },
    });

    // Porta do porão
    list.push({
      pos: level.doors.porao.center(),
      label: () => (f().chavePorao ? 'destrancar porta' : 'porta do porão'),
      enabled: () => !level.doors.porao.isOpen,
      use: () => {
        if (!f().chavePorao) {
          audio.click(0.4);
          hud.say('Davi: O porão. Trancado.', 2.5);
          return;
        }
        f().poraoAberto = true;
        level.doors.porao.open();
        level.rebuildNav();
        audio.creak();
        this.refreshObjective();
      },
    });

    // A fita
    list.push({
      pos: at('fita'),
      label: () => 'pegar a FITA 03',
      enabled: () => !f().fita && f().poraoAberto,
      use: () => this.tapeCutscene(),
    });

    // Chave dos fundos (escritório)
    list.push({
      pos: at('chaveFundos'),
      label: () => 'pegar chave',
      enabled: () => !f().chaveFundos,
      use: () => {
        f().chaveFundos = true;
        this.hide('chaveFundos');
        audio.pickup();
        hud.say(f().fita ? 'Davi: A chave dos fundos! Pra cozinha, agora!' : 'Davi: Uma chave escrito "FUNDOS".', 3);
        this.refreshObjective();
        if (f().fita) {
          this.saveCheckpoint('fugaChave');
          setTimeout(() => this.sms('corre.'), 1500);
        }
      },
    });

    // Porta dos fundos (saída)
    list.push({
      pos: level.doors.fundos.center(),
      label: () => (f().fita && f().chaveFundos ? 'FUGIR' : 'porta dos fundos'),
      enabled: () => this.phase === 'play',
      use: () => {
        if (!f().chaveFundos) {
          audio.click(0.4);
          hud.say(f().fita ? 'Davi: Trancada! A chave tá no escritório...' : 'Davi: Porta dos fundos. Trancada.', 3);
          return;
        }
        if (!f().fita) {
          hud.say('Davi: Não vou embora sem a fita.', 3);
          return;
        }
        this.ending();
      },
    });

    // Pilhas / carregadores
    for (const id of ['pilha1', 'pilha2', 'pilha3', 'pilha4', 'pilha5']) {
      list.push({
        pos: at(id),
        label: () => 'pegar pilhas',
        enabled: () => !this.picked.has(id),
        use: () => {
          this.hide(id);
          this.pilhas++;
          audio.pickup();
          hud.say(`Pilhas no bolso (${this.pilhas}) · [TAB] pra usar quando precisar`, 3);
        },
      });
    }

    // Secretária eletrônica (sala)
    list.push({
      pos: at('secretaria'),
      label: () => (!this.f.energia ? 'secretária eletrônica (sem energia)' : this.f.secretariaOuvida ? 'ouvir a mensagem de novo' : 'ouvir secretária eletrônica (1 mensagem)'),
      enabled: () => !this.busy && this.threat === 'none' && this.f.chegou,
      use: () => {
        if (!this.f.energia) {
          hud.say('Davi: Desligada. Tem uma fita dentro... quando voltar a luz eu escuto.', 3.5);
          return;
        }
        this.playMachine();
      },
    });

    // Rádio (cozinha) — só dá pra desligar depois que ele liga sozinho
    list.push({
      pos: at('radio'),
      label: () => 'desligar o rádio',
      enabled: () => this.radioOn,
      use: () => {
        this.setRadio(false);
        audio.click(0.5);
        hud.say('Davi: ...', 1.5);
      },
    });

    // Videocassete (porão): FITA 02
    list.push({
      pos: at('vcr'),
      label: () => (this.f.fita02Vista ? 'assistir a FITA 02 de novo' : 'colocar a FITA 02 no videocassete'),
      enabled: () => !this.busy && this.threat === 'none' && !f().fita,
      use: () => this.watchTape02(),
    });

    this.interactables = list;
  }

  private openNote(id: string, fromInv = false): void {
    const first = !this.notesRead.has(id);
    this.notesRead.add(id);
    this.noteOpen = true;
    this.noteFromInv = fromInv;
    this.overlayT = 0;
    const count = NOTE_ORDER.filter((n) => this.notesRead.has(n)).length;
    const meta = NOTE_META[id];
    this.g.inv.showReader(
      { title: `${meta.title} · ${count}/5`, text: NOTES[id], comment: meta.comment, panic: meta.panic },
      fromInv ? 'E / CLIQUE voltar pro inventário' : 'E / CLIQUE fechar · guardado no inventário [TAB]',
    );
    this.g.audio.click(0.5);
    if (!fromInv) this.setControl(false, true);
    if (first && id === 'bilhete2') this.refreshObjective();
  }

  private closeNote(): void {
    this.noteOpen = false;
    this.g.inv.hideReader();
    if (!this.noteFromInv) this.setControl(true);
  }

  // ==========================================================================
  //  INVENTÁRIO (o mundo fica pausado enquanto está aberto)
  // ==========================================================================

  /** Bilhete aberto ou inventário aberto: o jogo pausa e só esta tela recebe input. */
  get overlayOpen(): boolean {
    return this.noteOpen || this.g.inv.isOpen;
  }

  private invItems(): InvItem[] {
    const f = this.f;
    const { phone, weapon, inv, audio } = this.g;
    const items: InvItem[] = [];
    for (const id of NOTE_ORDER) {
      if (!this.notesRead.has(id)) continue;
      items.push({
        id, icon: 'note', name: NOTE_META[id].title.split(' · ')[0],
        desc: NOTES[id].split('\n')[0] + ' — folha arrancada de caderno, letra do tio Osvaldo.',
        action: { label: 'ler', enabled: true, run: () => this.openNote(id, true) },
      });
    }
    if (this.pilhas > 0) {
      const full = phone.battery >= 98;
      items.push({
        id: 'pilha', icon: 'battery', name: 'PILHAS AA', count: this.pilhas,
        desc: `Pilhas de controle remoto, meio oxidadas. Dá pra improvisar no carregador do celular: +${CONFIG.batteryPickup}% de bateria.\nBateria agora: ${Math.round(phone.battery)}%.`,
        action: {
          label: full ? 'bateria cheia' : `usar (+${CONFIG.batteryPickup}%)`,
          enabled: !full,
          run: () => {
            this.pilhas--;
            phone.addBattery(CONFIG.batteryPickup);
            this.lowBatteryHint = phone.battery < 15;
            audio.pickup();
            inv.refresh(this.invItems());
          },
        },
      });
    }
    if (f.chaveEscritorio && !f.escritorioAberto)
      items.push({ id: 'chaveEscritorio', icon: 'key', name: 'CHAVE DO ESCRITÓRIO',
        desc: 'Chave pequena de latão com um pedaço de fita crepe: "ESCRIT.".\nPorta do lado leste do corredor.' });
    if (f.chavePorao && !f.poraoAberto)
      items.push({ id: 'chavePorao', icon: 'keyOld', name: 'CHAVE DO PORÃO',
        desc: 'Comprida e enferrujada. Tava trancada na gaveta do criado-mudo, código 3110.\nPorta do lado oeste do corredor.' });
    if (f.chaveFundos)
      items.push({ id: 'chaveFundos', icon: 'keyGray', name: 'CHAVE DOS FUNDOS',
        desc: 'Chave cinza com "FUNDOS" escrito a caneta. A saída pela cozinha.' });
    if (f.fita)
      items.push({ id: 'fita', icon: 'tape', name: 'FITA 03',
        desc: 'VHS sem caixa, etiqueta escrita em vermelho. Tá morna, como se tivesse acabado de sair do aparelho.\nEmbaixo da etiqueta, um adesivo velho: "VÍDEO CENTRAL · SANTA RITA · CÓPIA".\nO tio escreveu: "não assiste. Queima."' });
    if (this.hasGun || weapon.reserve > 0) {
      items.push({ id: 'municao', icon: 'ammo', name: 'BALAS .38', count: weapon.reserve,
        desc: this.hasGun
          ? `Tambor: ${weapon.mag}/${CONFIG.magSize} · reserva: ${weapon.reserve}.\nRecarrega com R. Não resolve o Inquilino, mas derruba os bonecos.`
          : `${weapon.reserve} balas soltas de .38. Sem uma arma, não servem pra nada.` });
    }
    return items;
  }

  private openInventory(): void {
    this.overlayT = 0;
    this.setControl(false);
    this.g.hud.setPrompt(null);
    this.g.inv.open(this.invItems());
    this.g.audio.click(0.6);
  }

  private closeInventory(): void {
    this.g.inv.close();
    this.g.audio.click(0.5);
    this.setControl(true);
  }

  /** Chamado pelo loop no lugar de update() enquanto overlayOpen. */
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
    if (input.wasPressed('Tab') || input.wasPressed('KeyI')) return this.closeInventory();
    if (input.wasPressed('KeyA') || input.wasPressed('ArrowLeft')) inv.move(-1, 0);
    if (input.wasPressed('KeyD') || input.wasPressed('ArrowRight')) inv.move(1, 0);
    if (input.wasPressed('KeyW') || input.wasPressed('ArrowUp')) inv.move(0, -1);
    if (input.wasPressed('KeyS') || input.wasPressed('ArrowDown')) inv.move(0, 1);
    if (input.wheel) inv.move(input.wheel, 0);
    if (ok) inv.activate();
  }

  private updateInteraction(): void {
    const { camera, hud, input } = this.g;
    if (this.noteOpen) return;
    if (!this.playerControl) {
      hud.setPrompt(null);
      return;
    }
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
    if (best && input.wasPressed('KeyE')) best.use();
    else if (this.phase === 'play' && (input.wasPressed('Tab') || input.wasPressed('KeyI'))) this.openInventory();
  }

  // ==========================================================================
  //  CÔMODOS: gatilhos ao entrar/sair
  // ==========================================================================

  private onRoomChange(prev: RoomName, now: RoomName): void {
    const { hud } = this.g;
    const f = this.f;

    if (now === 'sala' && !f.salaEntrou) {
      f.salaEntrou = true;
      hud.setObjective(this.currentObjective());
      this.sayLater([
        ['Davi: Cheiro de mofo... e de fumaça velha.', 0.8, 3],
      ]);
      if (!f.fb1) setTimeout(() => { if (this.phase === 'play' && !f.fb1) this.flashbackSala(); }, 2600);
    }

    // O manequim da sala muda de lugar quando você não está lá
    if (prev === 'sala' && this.threat === 'none' && !f.fita && Math.random() < 0.6) {
      const m = this.mannequin('sala');
      if (m && m.health > 0) {
        const spot = SALA_MANNEQUIN_SPOTS[Math.floor(Math.random() * SALA_MANNEQUIN_SPOTS.length)];
        m.holder.position.copy(spot);
        m.holder.lookAt(0, 0, 0);
        syncMannequinCollider(m);
      }
    }

    // susto da lâmpada adiado (a chave foi pega no escuro): acontece ao voltar com a luz ligada
    if (now === 'cozinha' && f.energia && f.chaveEscritorio && !f.cozinhaSusto && this.threat === 'none') {
      setTimeout(() => { if (this.room === 'cozinha' && !this.f.cozinhaSusto) this.kitchenScare(); }, 1500);
    }

    if (now === 'escritorio' && !f.sistema) hud.say(f.arma ? 'Davi: A central das câmeras. O rack tá ali no canto.' : 'Davi: O rack das câmeras... e o revólver do tio em cima da mesa.', 4);

    if (now === 'corredor' && f.sistema && !f.corredorSusto && !f.chavePorao) this.corridorScare();

    if (now === 'quarto' && f.sistema && !f.chavePorao && this.threat === 'none') this.startGuard();
    if (prev === 'quarto' && this.threat === 'guard') this.stopGuard();

    if (now === 'banheiro' && !f.banheiroSusto) this.banheiroPending = true;
    if (prev === 'banheiro') this.banheiroPending = false;

    if (now === 'porao' && f.poraoAberto && !f.poraoEntrou) {
      f.poraoEntrou = true;
      hud.say('Davi: Tio...? Tem alguém aqui embaixo?', 3.5);
    }
  }

  private async sayLater(lines: [string, number, number][]): Promise<void> {
    let t = 0;
    for (const [text, at, dur] of lines) {
      await this.g.seq.wait(at - t);
      t = at;
      this.g.hud.say(text, dur);
    }
  }

  // ==========================================================================
  //  AMEAÇAS
  // ==========================================================================

  private startGuard(): void {
    const { level, phone, hud } = this.g;
    this.threat = 'guard';
    this.stunT = 1.5;
    this.glitchT = 7;
    level.entity.position.copy(GUARD_SPOT);
    level.entity.visible = true;
    if (!this.f.quartoDica) {
      this.f.quartoDica = true;
      phone.select(4);
      phone.raise();
      hud.say('Ele está aqui. Mantenha a CAM 05 nele: enquanto a câmera vê, ele não se mexe. [ESPAÇO] pula pra câmera com movimento.', 7);
      setTimeout(() => this.sms('não deixa a imagem chiar.'), 7000);
    }
  }

  private stopGuard(): void {
    this.threat = 'none';
    this.g.audio.setEntityBreath(null, 0);
    this.g.level.setEntityFrozen(false);
    this.g.level.entity.visible = false;
    this.g.audio.setFear(0);
    this.fear = 0;
  }

  /** A câmera do celular está vendo a entidade agora? */
  private entitySeenByPhone(): boolean {
    const { phone } = this.g;
    if (!phone.working || phone.glitching || phone.raiseAmount < TUNING.phoneRaisedToFreeze) return false;
    return this.camSeesEntity(phone.activeCamera);
  }

  /** Atualiza o detector de movimento do celular (quais câmeras veem ele). */
  private updateMotion(dt: number): void {
    const { phone, level } = this.g;
    this.motionT -= dt;
    if (this.motionT > 0) return;
    this.motionT = 0.25;
    const active = this.threat !== 'none' && level.entity.visible && phone.working;
    phone.motion = phone.cameras.map((c) => active && this.camSeesEntity(c));
  }

  private camSeesEntity(cam: THREE.PerspectiveCamera): boolean {
    const { level } = this.g;
    _m.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    _frustum.setFromProjectionMatrix(_m);
    _v.copy(level.entity.position);
    _v.y = 1.1; // meio do corpo (ele é corcunda)
    if (!_frustum.containsPoint(_v)) return false;
    _v2.copy(_v).sub(cam.position);
    const dist = _v2.length();
    _ray.set(cam.position, _v2.normalize());
    _ray.far = Math.max(0.01, dist - 0.4);
    return _ray.intersectObjects(level.shootables, true).length === 0;
  }

  /** Chamado pela arma: a bala acertou a entidade invisível? */
  handleShot(ray: THREE.Ray, maxDist: number): boolean {
    const { level, player, hud, audio } = this.g;
    if (this.threat === 'none' || !level.entity.visible) return false;
    const p = level.entity.position;
    _box.min.set(p.x - 0.45, 0, p.z - 0.45);
    _box.max.set(p.x + 0.45, 1.75, p.z + 0.45);
    const hit = ray.intersectBox(_box, _v);
    if (!hit || ray.origin.distanceTo(hit) > maxDist) return false;

    const spots = this.threat === 'guard' ? GUARD_STUN : HUNT_STUN;
    let far = spots[0];
    for (const s of spots) if (s.distanceTo(player.position) > far.distanceTo(player.position)) far = s;
    level.entity.position.copy(far);
    this.stunT = TUNING.entityStun;
    this.staticAmt = 0.7;
    audio.staticBurst(0.5);
    audio.hurt();
    hud.say('Davi: Acertei... alguma coisa.', 2.5);
    return true;
  }

  private updateEntity(dt: number, speed: number): void {
    const { level, player, audio, phone } = this.g;
    const e = level.entity;

    // Chiado aleatório: por meio segundo a câmera não segura ele
    this.glitchT -= dt;
    if (this.glitchT <= 0) {
      phone.glitch(0.6);
      this.glitchT = TUNING.glitchEvery[0] + Math.random() * (TUNING.glitchEvery[1] - TUNING.glitchEvery[0]);
    }

    this.stunT = Math.max(0, this.stunT - dt);
    const frozen = this.stunT > 0 || this.entitySeenByPhone();
    level.setEntityFrozen(frozen);
    this.chaseBlend = frozen ? 0 : Math.min(1, this.chaseBlend + dt / TUNING.entityRampUp);
    if (!frozen) {
      this.chase(e.position, speed * (0.2 + 0.8 * this.chaseBlend * this.chaseBlend) * dt);
      e.lookAt(player.position.x, 0, player.position.z); // congelado ele nem vira
    }

    const dist = Math.hypot(e.position.x - player.position.x, e.position.z - player.position.z);
    this.fear = THREE.MathUtils.clamp(1 - dist / 7, 0, 1);
    audio.setFear(this.fear);

    // passos pesados (pelo quanto andou) e respiração com posição
    const moved = e.position.distanceTo(this.lastEntityPos);
    this.lastEntityPos.copy(e.position);
    if (moved < 0.5) this.entityStepDist += moved;
    if (this.entityStepDist > 0.85) {
      this.entityStepDist = 0;
      audio.heavyStep({ x: e.position.x, y: 0, z: e.position.z });
    }
    audio.setEntityBreath({ x: e.position.x, y: 1.3, z: e.position.z }, THREE.MathUtils.clamp(1 - dist / 12, 0, 1));
    if (this.fear > 0.3) {
      this.heartbeatT -= dt;
      if (this.heartbeatT <= 0) {
        audio.heartbeat();
        this.heartbeatT = THREE.MathUtils.lerp(1.1, 0.4, this.fear);
      }
    }
    if (dist < TUNING.entityKillDist && !frozen) this.die();
  }

  private updateMannequins(dt: number): void {
    const { level, player, camera, audio, hud } = this.g;
    camera.getWorldDirection(_fwd);
    for (const m of level.mannequins) {
      if (m.health <= 0 || !m.holder.visible) continue;
      m.hitCooldown = Math.max(0, m.hitCooldown - dt);
      const pos = m.holder.position;
      _v.set(pos.x, 1.2, pos.z).sub(camera.position);
      const d = _v.length();
      if (d > 16) continue; // longe demais, fica parado
      const seen = _v.normalize().dot(_fwd) > 0.55;
      if (!seen && m.hitCooldown <= 0) {
        this.chase(pos, TUNING.mannequinSpeed * dt);
        m.holder.lookAt(player.position.x, 0, player.position.z);
        syncMannequinCollider(m);
        m.holder.userData.creakT = (m.holder.userData.creakT ?? 0) - dt;
        if (m.holder.userData.creakT <= 0) {
          m.holder.userData.creakT = 0.5 + Math.random() * 0.7;
          audio.plasticCreak({ x: pos.x, y: 1.2, z: pos.z });
        }
      }
      const md = Math.hypot(pos.x - player.position.x, pos.z - player.position.z);
      if (md < TUNING.mannequinHitDist && m.hitCooldown <= 0) {
        m.hitCooldown = 1.8;
        _v.set(pos.x - player.position.x, 0, pos.z - player.position.z).normalize().multiplyScalar(1.4);
        pos.add(_v);
        syncMannequinCollider(m);
        this.health--;
        this.hurtLevel = 1;
        hud.setHealth(this.health / TUNING.playerHealth);
        hud.hurt();
        audio.hurt();
        player.addRecoil(-0.15);
        if (this.health <= 0) this.die();
      }
    }
  }

  /** Anda na direção do jogador desviando das paredes (campo de fluxo). */
  private chase(pos: THREE.Vector3, step: number): void {
    const { player, level } = this.g;
    const direct = Math.hypot(pos.x - player.position.x, pos.z - player.position.z) < 1.2;
    if (direct || !level.nav.step(pos, _v2)) _v2.set(player.position.x, 0, player.position.z);
    _v2.sub(pos);
    _v2.y = 0;
    const len = _v2.length();
    if (len < 0.001) return;
    pos.addScaledVector(_v2, Math.min(step, len) / len);
  }

  /** Durante a exploração: às vezes ele aparece na câmera de um cômodo onde você NÃO está. */
  private onCamSwitch(i: number): void {
    if (this.threat !== 'none' || this.phase !== 'play') return;
    const { level, phone } = this.g;
    level.entity.visible = false;
    if (this.f.sistema && level.cameraRooms[i] !== this.room && Math.random() < 0.25) {
      this.placeEntity(PEEK_SPOTS[i], phone.cameras[i].position);
      level.entity.visible = true;
    }
  }

  // ==========================================================================

  private mannequin(name: string): Mannequin | undefined {
    return this.g.level.mannequins.find((m) => m.name === name);
  }

  private placeEntity(pos: THREE.Vector3, lookAt: THREE.Vector3): void {
    const e = this.g.level.entity;
    e.position.copy(pos);
    e.lookAt(lookAt.x, 0, lookAt.z);
  }

  private cctv(index: number | null, prefix = ''): void {
    const { phone, hud } = this.g;
    this.cctvView = index === null ? null : phone.cameras[index];
    if (index !== null) {
      this.g.cinema.setFill(0);
      this.viewMode = 'cctv';
      this.letterTarget = 0;
      hud.setFilm(false);
      hud.caption(null);
    }
    hud.showCctv(index === null ? null : `${prefix}CAM ${String(index + 1).padStart(2, '0')}  ${phone.cameraName(index)}`);
  }

  private setGun(has: boolean): void {
    this.hasGun = has;
    this.g.body.hasGun = has;
    this.g.hud.setGun(has);
    this.g.weapon.root.visible = has && this.playerControl;
  }

  private setControl(on: boolean, keepViewmodels = false): void {
    const { weapon, phone, hud } = this.g;
    this.playerControl = on;
    weapon.root.visible = (on || keepViewmodels) && this.hasGun;
    phone.root.visible = on || keepViewmodels;
    hud.setGameplay(on);
    if (!on) hud.setPrompt(null);
  }

  update(dt: number): void {
    const { level, player, camera } = this.g;
    this.time += dt;
    this.staticAmt = Math.max(0, this.staticAmt - dt * 2.2);
    this.flash = Math.max(0, this.flash - dt * 1.6);
    this.letterbox += (this.letterTarget - this.letterbox) * Math.min(1, dt * 3);
    this.g.cinema.update(dt);
    this.updateCar(dt);
    for (const a of [this.osvaldo, this.kid, this.jair]) if (a.root.visible) a.update(dt);
    // cutscene de cinema: ESPAÇO / clique pula a fala atual
    if (this.phase === 'cutscene' && !this.g.hud.cineVisible && (this.g.input.wasPressed('Space') || this.g.input.mouseClicked(0))) this.g.seq.advance();

    // secretária com mensagem nova: bipa de tempos em tempos até alguém ouvir
    if (this.phase === 'play' && this.f.energia && !this.f.secretariaOuvida && this.threat === 'none') {
      this.beepT -= dt;
      if (this.beepT <= 0) {
        this.beepT = 7;
        this.g.audio.beep(level.props.secretaria.getWorldPosition(new THREE.Vector3()));
      }
    }
    for (const m of level.mannequins) this.shovePos.get(m.name)?.set(m.holder.position.x, 1.3, m.holder.position.z);
    this.updateInteraction();

    // Tela de texto: espaço/E/clique completa a digitação; de novo, avança
    const { input, hud, seq } = this.g;
    if (hud.cineVisible && (input.wasPressed('Space') || input.wasPressed('KeyE') || input.mouseClicked(0))) {
      if (hud.isTyping()) hud.finishTyping();
      else seq.advance();
    }

    // HUD da bateria + respiração do Davi (cansado/ferido)
    this.g.hud.setBattery(this.g.phone.battery, this.g.phone.flashlight);
    if (!this.lowBatteryHint && this.g.phone.battery < 15 && this.g.phone.online && this.phase === 'play') {
      this.lowBatteryHint = true;
      this.g.hud.say(this.pilhas > 0
        ? 'Davi: A bateria tá acabando... tenho pilha no bolso. [TAB]'
        : 'Davi: A bateria tá acabando... sem câmera eu não seguro ele. Preciso de pilhas.', 4.5);
    }
    this.hurtLevel = Math.max(0, this.hurtLevel - dt * 0.15);
    const hurtBreath = (1 - this.health / TUNING.playerHealth) * 0.6;
    this.g.audio.setPlayerBreath(this.playerControl ? Math.max(player.exhaustion, hurtBreath, this.hurtLevel * 0.8) : 0);
    if (this.radioOn) {
      this.radioT -= dt;
      if (this.radioT <= 0) this.setRadio(false);
    }

    if (this.phase === 'play') {
      this.updateDirector(dt);
      this.updateMotion(dt);
      const now = roomOf(player.position);
      if (now !== this.room) {
        const prev = this.room;
        this.room = now;
        this.onRoomChange(prev, now);
      }

      // Susto do banheiro: espera você virar as costas pra porta
      if (this.banheiroPending && player.position.z < -3.2) {
        camera.getWorldDirection(_fwd);
        _v.set(-0.5 - player.position.x, 0, -2 - player.position.z).normalize();
        if (_fwd.x * _v.x + _fwd.z * _v.z < -0.3) this.bathroomScare();
      }

      if (this.threat !== 'none') {
        this.navT -= dt;
        if (this.navT <= 0) {
          level.nav.computeFrom(player.position);
          this.navT = 0.3;
        }
      }
      if (this.threat === 'guard') {
        this.updateEntity(dt, TUNING.guardSpeed);
      } else if (this.threat === 'hunt') {
        this.huntTime += dt;
        this.updateEntity(dt, TUNING.entitySpeed + Math.min(this.huntTime / 60, 1) * TUNING.entitySpeedGain);
        this.updateMannequins(dt);
      } else if (this.fear > 0) {
        this.fear = Math.max(0, this.fear - dt);
        this.g.audio.setFear(this.fear);
      }
    }
  }
}
