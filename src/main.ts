import * as THREE from 'three';
import { CONFIG } from './config';
import { LAYERS } from './layers';
import { Input } from './Input';
import { AudioFx } from './AudioFx';
import { Hud } from './Hud';
import { Player } from './Player';
import { Weapon, type ShootWorld } from './Weapon';
import { Phone, withCameraFog } from './Phone';
import { PlayerBody } from './PlayerBody';
import { PostFX } from './PostFX';
import { Sequencer } from './Sequencer';
import { Story, type SaveData, type GameCtx } from './Story';
import { Chapter2, type Cap2Save } from './Chapter2';
import { buildLevel } from './Level';
import { Menu } from './Menu';
import { applyPS1 } from './Retro';
import { Inventory } from './Inventory';
import { TouchControls } from './TouchControls';
import { Cinema } from './Cinema';
import { buildExterior } from './Exterior';
import { loadHandFonts, onHandFonts } from './Scrawl';
import { settings, onSettings, loadProgress, clearProgress, takeAutoContinue, chapterUnlocked } from './Settings';

// --- Renderer / cena ---------------------------------------------------------
const container = document.getElementById('app')!;
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(1);
const MOBILE = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
if (MOBILE) {
  // celular: um pouco mais de definição (tela pequena e densa) e câmera do celular menos pesada
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.25));
  CONFIG.feedFps = 10;
}
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
container.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x030304);
scene.fog = new THREE.FogExp2(0x030304, 0.09);

const camera = new THREE.PerspectiveCamera(CONFIG.fov, innerWidth / innerHeight, 0.01, 60);
camera.layers.enable(LAYERS.VIEWMODEL);
scene.add(camera);

// --- Sistemas ----------------------------------------------------------------
const input = new Input(renderer.domElement);
const touch = input.touch ? new TouchControls(input) : null;
const audio = new AudioFx();
loadHandFonts();
const hud = new Hud();
const inv = new Inventory();
onHandFonts(() => inv.clearPages());
const seq = new Sequencer();
const level = buildLevel(scene);

const player = new Player(camera, input, level.colliders);
player.spawn(level.spawn.position, level.spawn.yaw);
player.onStep = () => audio.step();

const world: ShootWorld = { scene, shootables: level.shootables };
const weapon = new Weapon(camera, world, input, player, audio, hud);
const phone = new Phone(camera, level.cameraSpots, input, player, audio);

const body = new PlayerBody(player);
scene.add(body.root);

const post = new PostFX(innerWidth, innerHeight);

const cinema = new Cinema();
scene.add(cinema.camera); // pra luz de preenchimento presa nela funcionar
const ext = buildExterior(scene, level.colliders);
ext.setZone('casa'); // fundo do menu: a casa
const ctx: GameCtx = { camera, player, weapon, phone, body, level, hud, audio, input, seq, inv, scene, cinema, ext };
const story1 = new Story(ctx);
// o capítulo 2 só monta a locadora quando for jogado
let chapter2: Chapter2 | null = null;
const getChapter2 = () => (chapter2 ??= new Chapter2(ctx));
/** O capítulo que está rodando agora (o loop fala só com ele). */
let story: Story | Chapter2 = story1;
inv.onMoveSound = () => audio.click(0.8);
inv.onSelectSound = () => audio.click(1.1);
world.specialHit = (ray, maxDist) => story.handleShot(ray, maxDist);

onSettings(() => {
  CONFIG.fov = settings.fov;
  audio.setVolumes(settings.volume, settings.ambience);
});

applyPS1(scene);
setInterval(() => applyPS1(scene), 2000); // modelos esculpidos chegam depois

// --- Menus / fluxo -------------------------------------------------------------
let paused = true;
let started = false;

function unlockAudio(): void {
  const first = !audio.ready;
  audio.unlock();
  audio.setVolumes(settings.volume, settings.ambience);
  if (first) {
    audio.placeAmbience({
      clock: { x: 3.55, y: 1.6, z: 6.5 },   // relógio na estante da sala
      fridge: { x: -8.55, y: 1.0, z: 7.55 }, // geladeira
      tv: { x: -7.05, y: 0.6, z: -11.4 },    // TVs do porão
    });
  }
}

function startGame(save: SaveData | Cap2Save | null): void {
  unlockAudio();
  menu.show(null);
  started = true;
  paused = false;
  level.entity.visible = false;
  input.endFrame(); // não deixa o Enter do menu pular a intro
  if (save && (save as Cap2Save).chapter === 2) {
    story = getChapter2();
    story.start(save as Cap2Save);
  } else {
    story = story1;
    story1.start(save as SaveData | null);
  }
  input.requestLock();
}

const menu = new Menu({
  hasSave: () => !!loadProgress(),
  onContinue: () => startGame(loadProgress<SaveData | Cap2Save>()),
  onNew: () => {
    clearProgress();
    startGame(null);
  },
  hasChapter2: () => chapterUnlocked() >= 2,
  onChapter2: () => {
    clearProgress();
    startGame({ chapter: 2, cp: 'novo' } as Cap2Save);
  },
  onResume: () => {
    menu.show(null);
    paused = false;
    input.requestLock();
  },
  onQuit: () => location.reload(),
  onFirstInput: unlockAudio,
  onSelect: () => audio.click(1.1),
  onMove: () => audio.click(0.7),
});

input.onLockChange = (locked) => {
  if (story.finished || !started) return;
  if (locked) {
    paused = false;
    if (menu.screen === 'pause') menu.show(null);
  } else if (!menu.open) {
    paused = true;
    menu.show('pause');
  }
};

hud.setGameplay(false);
if (takeAutoContinue() && loadProgress()) menu.show('resume'); // voltou da morte
else menu.show('boot');

addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  post.setSize(innerWidth, innerHeight);
});

// --- Fundo do menu: câmera do corredor, e ele chegando mais perto a cada chiado --
const menuCam = phone.cameras[2];
let menuT = 0;
let menuStep = 0;
let menuStatic = 0;
function updateMenuBackground(dt: number, time: number): void {
  menuT += dt;
  menuStatic = Math.max(0, menuStatic - dt * 2);
  level.update(dt, time);
  if (menuT > 4.5) {
    menuT = 0;
    menuStep = (menuStep + 1) % 7;
    menuStatic = 1;
    audio.staticBurst(0.3);
    const e = level.entity;
    e.visible = menuStep > 0;
    e.position.set(-8 + menuStep * 1.9, 0, -1);
    e.lookAt(menuCam.position.x, 0, menuCam.position.z);
  }
  const c = document.getElementById('m-counter');
  if (c) {
    const s = Math.floor(time);
    c.textContent = `SP ${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  }
}

// --- Loop --------------------------------------------------------------------
let last = performance.now();
let time = 0;

function frame(now: number): void {
  requestAnimationFrame(frame);

  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;

  if (!started) {
    time += dt;
    updateMenuBackground(dt, time);
  } else if (!paused && story.overlayOpen) {
    // inventário / bilhete aberto: mundo congelado, só a tela recebe input
    story.updateOverlay(dt);
  } else if (!paused) {
    time += dt;
    if (input.wasPressed('Enter')) story.skip();
    seq.update(dt);

    if (story.playerControl) {
      player.update(dt);
      if (story.hasGun) weapon.update(dt);
      phone.update(dt, weapon.aiming);
    }
    body.phoneUp = phone.raiseAmount > 0.5;
    body.update(dt);
    level.update(dt, time);
    ext.update(dt, time);
    story.update(dt);
    hud.update(dt, time);
    if (!story.cctvView) phone.renderFeed(renderer, scene, dt);
    camera.updateMatrixWorld();
    audio.updateListener(camera);
  }

  // Câmera de segurança em tela cheia (menu/cutscene) ou visão do jogador
  const view = !started ? menuCam : story.cctvView ?? camera;
  const oldAspect = view.aspect;
  if (view !== camera) {
    view.aspect = innerWidth / innerHeight;
    view.updateProjectionMatrix();
  }
  const mode = !started ? 'cctv' : view === camera ? 'player' : story.viewMode;
  post.setEffects(mode, started ? story.staticAmt : menuStatic, started ? story.fear : 0, started ? story.letterbox : 0, started ? story.flash : 0);
  if (mode === 'cctv') withCameraFog(scene, () => post.render(renderer, scene, view, time));
  else post.render(renderer, scene, view, time);
  if (view !== camera) {
    view.aspect = oldAspect;
    view.updateProjectionMatrix();
  }

  // controles de toque: some nos menus, muda pra "cena" em cutscene/inventário/bilhete
  touch?.setMode(!started || paused || story.finished ? 'hidden' : story.playerControl && !story.overlayOpen ? 'play' : 'scene');

  input.endFrame();
}

player.update(0);
phone.renderFeed(renderer, scene, 1);
requestAnimationFrame(frame);

// PWA: guarda o jogo no aparelho (só na versão de build; no "npm run dev" não registra)
const isDev = !!(import.meta as unknown as { hot?: unknown }).hot;
if ('serviceWorker' in navigator && !isDev) navigator.serviceWorker.register('/sw.js').catch(() => {});
